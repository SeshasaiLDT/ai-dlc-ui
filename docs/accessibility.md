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
  workspace, conversation (new, reopened, clarification, inline approval), task (completed and
  partial), artifact, approval (including its confirmation dialog), configuration, audit history,
  connections (page, add, assign and rotate dialogs) and models (page and register dialog).
  Desktop and Pixel 7 viewports. The conversation is also checked in both light and dark themes.
- No horizontal page scrolling at those viewports, and at 320 CSS pixels for workspaces, new chat, a conversation, task
  history, approvals, a task, a diff artifact, configuration, connections and models.
- The sidebar on a narrow screen is a drawer: it opens from a labelled toggle, closes with Escape,
  the close button or the scrim, and navigating closes it. The prompt is a labelled textarea sent
  with Enter (Shift+Enter for a new line) or the Send button. Progress and clarification regions
  are live regions or labelled regions, and citations are buttons.
- Keyboard only (desktop): creating a workspace, adding a connection and assigning a knowledge
  source, rejecting an approval, the skip link, focus staying
  out of the page behind an open dialog, focus return on Escape, and a visible focus outline.

Screenshots in `docs/screenshots/` were reviewed for layout at desktop and mobile widths.

## Not checked

- Screen readers (VoiceOver, NVDA, JAWS).
- Firefox, Safari and physical touch devices.
- Browser zoom and text-spacing overrides, other than the 320px reflow check.
- Windows high-contrast mode.
- Usability testing with disabled users.
