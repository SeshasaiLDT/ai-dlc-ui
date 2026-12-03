"""Run the real ai-dlc-platform HTTP host locally, for checking the UI's contracts.

Real: the ASGI host, authentication boundary, authorization, workspace, session, task, planning,
recovery, orchestrator, A2A client, artifact and audit services, and the DynamoDB/S3 adapters.
Substituted: AWS (the platform's in-process doubles), identity (a fixed token table) and the
remote capability agents (a stub that echoes its input). Only the caller-access operations of the
console are wired here; the full-stack suite (docs/full-stack-e2e.md) covers the rest.
Local verification only. Never deploy.

Usage: AIDLC_PLATFORM_DIR=/path/to/ai-dlc-platform python scripts/local-platform/serve.py
"""

import os
import sys
from datetime import UTC, datetime
from pathlib import Path

platform = Path(os.environ["AIDLC_PLATFORM_DIR"]).resolve()
sys.path[:0] = [str(platform / "src"), str(platform / "tests")]

import uvicorn  # noqa: E402
from a2a.client import ClientCallContext  # noqa: E402
from a2a.types import Artifact, Part, StreamResponse, Task, TaskState, TaskStatus  # noqa: E402
from google.protobuf import json_format  # noqa: E402
from google.protobuf.struct_pb2 import Value  # noqa: E402
from support.operational import OperationalWorld  # noqa: E402
from support.operational_backend import BUCKET, TABLE  # noqa: E402
from test_artifact_registry import bindings_for, with_store  # noqa: E402
from test_gateway import A  # noqa: E402

from ai_dlc.adapters.agent_registry.in_memory import InMemoryAgentRegistryRepository  # noqa: E402
from ai_dlc.adapters.orchestrator.host import Dependencies, RuntimeApp  # noqa: E402
from ai_dlc.adapters.s3.local import LocalS3Client  # noqa: E402
from ai_dlc.application.agent_harness import ExecutionResult, ExecutionStatus  # noqa: E402
from ai_dlc.application.agent_registry import AgentRegistry  # noqa: E402
from ai_dlc.application.authentication import (  # noqa: E402
    AuthenticationService,
    InvalidCredentialsError,
    ValidatedIdentityClaims,
)
from ai_dlc.application.capability_agents.catalog import capability_manifest  # noqa: E402
from ai_dlc.application.orchestrator.service import Orchestrator, a2a_transport  # noqa: E402
from ai_dlc.composition.console import build_console_services  # noqa: E402
from ai_dlc.composition.operational import build_operational_state  # noqa: E402
from ai_dlc.domain.identity import Capability, ToolPermission  # noqa: E402

TOKENS = {"local-owner": "owner-user", "local-admin": "admin-user", "local-viewer": "viewer-user"}


class LocalTokens:
    def validate(self, credential):
        if credential.value not in TOKENS:
            raise InvalidCredentialsError
        return ValidatedIdentityClaims(subject_id=TOKENS[credential.value], provider="test")


class StubAgent:
    def __init__(self, card):
        self.card = card

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        pass

    async def send_message(self, wire, *, context):
        lineage = json_format.MessageToDict(wire.metadata)["ai_dlc"]
        received = json_format.MessageToDict(wire.message.parts[0].data)["input"]
        result = ExecutionResult(
            status=ExecutionStatus.SUCCEEDED,
            request_id=lineage["request_id"],
            correlation_id=lineage["correlation_id"],
            trace_id=lineage["trace_id"],
            output={
                "outcome": "completed",
                "summary": "Stub agent received: " + received["objective"],
            },
        )
        data = json_format.ParseDict(result.model_dump(mode="json"), Value())
        yield StreamResponse(
            task=Task(
                id="remote-" + lineage["request_id"],
                context_id=wire.message.context_id,
                status=TaskStatus(state=TaskState.TASK_STATE_COMPLETED),
                artifacts=[Artifact(artifact_id="result", parts=[Part(data=data)])],
            )
        )


def create_app():
    now = lambda: datetime.now(UTC)  # noqa: E731
    world = OperationalWorld(profiles=(with_store(A),))
    # The shared test roles grant no Git tools, which some capability manifests require.
    developer = world.roles.grants[0]
    object.__setattr__(
        developer,
        "tool_permissions",
        developer.tool_permissions | {ToolPermission.GIT_READ, ToolPermission.GIT_WRITE},
    )
    agents = InMemoryAgentRegistryRepository()
    registry = AgentRegistry(agents)
    for capability in Capability:
        manifest = capability_manifest(
            capability,
            endpoint=f"https://{capability.value.replace('_', '-')}.invalid/a2a",
            health={"status": "healthy", "checked_at": now()},
        )
        # Real input contracts, so the UI's requests are validated exactly as in production.
        registry.register(manifest.model_copy(update={"output_schema": {"type": "object"}}))
    credential = ClientCallContext()
    orchestrator = Orchestrator(
        registry,
        world.contexts,
        world.authorization,
        a2a_transport(call_context_factory=lambda _: credential, client_factory=StubAgent),
    )
    # Agent health is recorded at startup. Restart after a long idle session.
    state = build_operational_state(
        dynamodb_client=world.client,
        table_name=TABLE,
        contexts=world.contexts,
        authorization=world.authorization,
        registry=registry,
        orchestrator=orchestrator,
        s3_client=LocalS3Client(BUCKET),
        payload_bucket=BUCKET,
        bindings=bindings_for(A.initiative.id),
        artifact_buckets={"artifact-bucket": BUCKET},
        agent_repository=agents,
    )
    console = build_console_services(
        contexts=world.contexts,
        authorization=world.authorization,
        initiatives=world.initiatives,
        memberships=world.memberships,
    )
    return RuntimeApp(
        Dependencies(
            AuthenticationService(LocalTokens()),
            orchestrator,
            planning=state.planning,
            recovery=state.recovery,
            workspaces=state.workspaces,
            tasks=state.tasks,
            artifacts=state.artifacts,
            traces=state.traces,
            audit=state.audit_queries,
            tracer=state.tracer,
            access=console.access,
        )
    )


if __name__ == "__main__":
    port = int(os.environ.get("AIDLC_PLATFORM_PORT", "8089"))
    uvicorn.run(create_app(), host="127.0.0.1", port=port, log_level="warning", lifespan="off")
