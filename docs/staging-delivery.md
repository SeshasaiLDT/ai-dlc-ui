# Staging delivery

How this console is built, published and checked for a deployed environment. The
infrastructure (private bucket, CloudFront, API, agents, sign-in) belongs to
`ai-dlc-platform`; this repository supplies the build.

Nothing here has been run against an AWS account yet. Publishing and the staging browser suite
change a real environment and need authorization for it.

## What the browser gets

- Static files from a private S3 bucket, through CloudFront only.
- The platform API at `/invocations` on the same origin. No CORS and no second host.
- A public OIDC client (authorization code with PKCE). There is no client secret, no API key
  and no privileged credential in the build; `VITE_*` values are configuration, not secrets.
- Route guards are for navigation only. Every operation is authorized by the platform.

A published build is never the demo and never offers the development token sign-in: the
publish script unsets both modes, and the development sign-in is compiled out of any production
build.

## Compatibility with the platform

`.platform-revision` holds the full commit SHA on the platform's `develop` that this console
is tested against. CI checks out exactly that revision and runs the browser suites against it
(`fullstack` job). Advance the pin in a pull request when the platform changes; the suites
show whether the two still agree.

Order for a change that spans both repositories: merge the platform, then advance the pin here.

## Publish

From a clean checkout of the `develop` commit to deploy, with AWS credentials for the
environment's account:

```sh
PLATFORM=../ai-dlc-platform/infrastructure/terraform/platform
terraform -chdir=$PLATFORM output -json console_build_environment   # the VITE_* values
export VITE_OIDC_AUTHORITY=... VITE_OIDC_CLIENT_ID=... VITE_OIDC_SCOPE="openid email profile"
export AIDLC_CONSOLE_BUCKET=$(terraform -chdir=$PLATFORM output -raw console_bucket)
export AIDLC_DISTRIBUTION_ID=$(terraform -chdir=$PLATFORM output -raw cloudfront_distribution_id)

scripts/publish-console.sh --dry-run    # builds, shows what would change, uploads nothing
scripts/publish-console.sh
```

The script refuses a dirty tree or a commit that is not on `origin/develop`. It uploads hashed
assets as immutable, `index.html` as always-revalidate, and writes `build.json` with this
commit and the pinned platform revision, so a deployed console can always be identified:

```sh
curl -s https://<console host>/build.json
```

## Roll back

Check out the previous `develop` commit and run `scripts/publish-console.sh` again. The bucket
is versioned as a second line of defence. If the platform is rolled back to a build older than
this console's pin, publish the console commit whose pin matches.

## First end-to-end run in staging

After the platform's own smoke test passes (`scripts/deploy/platform.sh smoke` there):

```sh
npx playwright install chromium
AIDLC_STAGING_URL=https://<console host> \
AIDLC_STAGING_USER=<a staging user's email> \
AIDLC_STAGING_PASSWORD=<their password> \
AIDLC_STAGING_INITIATIVE="Travel Platform" \
npm run test:staging
```

It signs in through the identity provider's page, opens the initiative, creates a workspace,
asks the hosted Investigation agent a question and waits for a completed task, then reloads
to show the result is persisted. It records no trace, screenshot or video, because those
would capture the sign-in form and the session. Use a dedicated staging user and supply the
password from a secret store, not from shell history.

Expect to adjust the three sign-in selectors on the first run: the provider's page is not part
of this repository.

## What to expect in prototype staging

| Area                                       | Behaviour                                                                                |
| ------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Guided actions: Investigate, Assess impact | Run through hosted agents                                                                |
| Analyse code                               | Runs on retrieved knowledge only; repository reads are refused (no Git source connected) |
| Implement, Verify                          | End as failed, plainly: no Git source, no recorded provenance                            |
| Auto                                       | Deterministic routing only. With no matching rule it asks the user to pick an action     |
| Approvals inbox, configuration, members    | Not available: those stores are not deployed yet. The console shows the platform's error |
| Sign-out                                   | May not return to the console with Cognito; to be checked on the first run               |
| Empty knowledge store                      | Investigations complete and say the evidence was insufficient                            |
