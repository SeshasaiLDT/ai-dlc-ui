# Accessibility

No target was documented in this repository, so the target is WCAG 2.2 level AA. This records what
was checked. It is not a conformance claim.

## Built in

- Landmarks, one `h1` per page, a skip link, and a document title per page.
- Focus moves to the main content on client-side navigation.
- Dialogs use the native modal `dialog` element and return focus to the control that opened them.
- Every form control has a label. Loading, status and error messages use live regions.
- Status is always written as text, never shown by colour alone.
- Visible focus outline, controls at least 2.75rem tall, single-column layout on narrow screens.

## Checked automatically (`npm run test:e2e`, Chromium)

- axe rules tagged WCAG 2.0, 2.1 and 2.2 A and AA: sign-in, initiative selection, workspace list and
  workspace, Ask, task (completed and partial), artifact, approval (including its confirmation
  dialog), configuration and audit history. Desktop and Pixel 7 viewports.
- No horizontal page scrolling at those viewports, and at 320 CSS pixels for workspaces, Ask, task
  history, approvals, a task, a diff artifact and configuration.
- Keyboard only (desktop): creating a workspace, rejecting an approval, the skip link, focus staying
  out of the page behind an open dialog, focus return on Escape, and a visible focus outline.

Screenshots in `docs/screenshots/` were reviewed for layout at desktop and mobile widths.

## Not checked

- Screen readers (VoiceOver, NVDA, JAWS).
- Firefox, Safari and physical touch devices.
- Browser zoom and text-spacing overrides, other than the 320px reflow check.
- Windows high-contrast mode.
- Usability testing with disabled users.
