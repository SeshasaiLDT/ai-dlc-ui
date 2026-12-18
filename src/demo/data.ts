/** Fictional people and initiatives. Role grants mirror the platform's test composition. */
import type { Capability } from '../app/capabilities';
import type { InitiativeSummary } from '../platform/extensions';

export type DemoRole = 'developer' | 'initiative_admin' | 'viewer';

export interface Persona {
  id: string;
  name: string;
  description: string;
  memberships: Record<string, DemoRole>;
  /** May manage every connection and model deployment, in any initiative. */
  platformAdmin?: boolean;
}

export const PERSONAS: Persona[] = [
  {
    id: 'dana',
    name: 'Dana Developer',
    description: 'Developer in Atlas Travel and Field Operations',
    memberships: { 'atlas-travel': 'developer', 'field-operations': 'developer' },
  },
  {
    id: 'riley',
    name: 'Riley Admin',
    description: 'Initiative administrator and approver for Atlas Travel',
    memberships: { 'atlas-travel': 'initiative_admin' },
  },
  {
    id: 'pat',
    name: 'Pat Platform',
    description: 'Platform administrator; also administers Atlas Travel',
    memberships: { 'atlas-travel': 'initiative_admin' },
    platformAdmin: true,
  },
  {
    id: 'vic',
    name: 'Vic Viewer',
    description: 'Read-only member of Atlas Travel',
    memberships: { 'atlas-travel': 'viewer' },
  },
];

export const INITIATIVES: InitiativeSummary[] = [
  {
    initiative_id: 'atlas-travel',
    name: 'Atlas Travel',
    description: 'Fictional trip-planning product.',
  },
  {
    initiative_id: 'field-operations',
    name: 'Field Operations',
    description: 'Fictional field service platform.',
  },
];

const ALL: Capability[] = [
  'investigation',
  'change_impact',
  'code_analysis',
  'implementation',
  'verification',
];

export const GRANTS: Record<
  DemoRole,
  { capabilities: Capability[]; policyAdmin: boolean; approver: boolean }
> = {
  developer: { capabilities: ALL, policyAdmin: false, approver: false },
  initiative_admin: { capabilities: ALL, policyAdmin: true, approver: true },
  viewer: { capabilities: [], policyAdmin: false, approver: false },
};
