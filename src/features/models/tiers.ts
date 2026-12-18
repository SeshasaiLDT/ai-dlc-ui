import type { ModelRole, ModelView } from '../../platform/types';
import type { Tone } from '../tasks/status';

/** The roles a deployment can serve, in the order a request meets them. */
export const TIERS: { role: ModelRole; label: string; description: string }[] = [
  {
    role: 'routing',
    label: 'Routing',
    description:
      'Haiku-class, the first tier. Classifies each request and chooses what should handle it.',
  },
  {
    role: 'standard_reasoning',
    label: 'Standard reasoning',
    description: 'Sonnet-class. Where the work on a request starts.',
  },
  {
    role: 'deep_reasoning',
    label: 'Deep reasoning',
    description: 'Opus-class. Used when the escalation rules below call for it.',
  },
  {
    role: 'independent_reviewer',
    label: 'Independent review',
    description: 'Checks finished work with a deployment separate from the one that produced it.',
  },
];

export const roleLabel = (role: string) =>
  TIERS.find((tier) => tier.role === role)?.label ?? role.replaceAll('_', ' ');

/** The first tier a deployment is eligible for; it is listed there and names its other roles. */
export const primaryRole = (model: ModelView): ModelRole | null =>
  TIERS.find((tier) => model.spec.governance.eligible_roles.includes(tier.role))?.role ?? null;

export const AVAILABILITY: Record<ModelView['availability'], [string, Tone]> = {
  available: ['Available', 'good'],
  degraded: ['Degraded', 'warn'],
  unavailable: ['Unavailable', 'bad'],
  unknown: ['Availability not checked', 'neutral'],
};

export const REASONING_LEVELS = ['None', 'Basic', 'Moderate', 'Extended'];

export interface Preset {
  id: string;
  label: string;
  roles: ModelRole[];
  reasoning: number;
  tool_calling: boolean;
  structured_output: boolean;
  family: string;
  performance: string;
}

/**
 * Starting points for the four kinds of deployment. They set roles and capabilities only: the
 * model itself is always chosen from the inventory or typed, never assumed.
 */
export const PRESETS: Preset[] = [
  {
    id: 'haiku',
    label: 'Haiku (routing)',
    roles: ['routing'],
    reasoning: 0,
    tool_calling: false,
    structured_output: true,
    family: 'claude-haiku',
    performance: 'lowest',
  },
  {
    id: 'sonnet',
    label: 'Sonnet (standard reasoning)',
    roles: ['standard_reasoning'],
    reasoning: 2,
    tool_calling: true,
    structured_output: true,
    family: 'claude-sonnet',
    performance: 'balanced',
  },
  {
    id: 'opus',
    label: 'Opus (deep reasoning)',
    roles: ['deep_reasoning'],
    reasoning: 3,
    tool_calling: true,
    structured_output: true,
    family: 'claude-opus',
    performance: 'relaxed',
  },
  {
    id: 'reviewer',
    label: 'Independent reviewer',
    roles: ['independent_reviewer'],
    reasoning: 2,
    tool_calling: false,
    structured_output: true,
    family: '',
    performance: 'balanced',
  },
];
