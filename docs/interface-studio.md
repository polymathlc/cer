# Science interface

The original main page and `arcade-ui.css` remain the default. Both CER
and Study Buddy use the same `interface-release.js`. The old
`config/admin.arcadeUi` and browser settings have no effect on this release.

## Review and publish

Sign in directly as the verified owner on the usual site. **Community**
shows **Private preview** and a **Publish** button. Sign in with the same
account in Study Buddy if a different origin requires it. Testing on the
site uses the usual live services and saving behaviour. Use sample content.
No new privileges are granted by the preview.

**Publish** opens a confirmation. **Keep private** or Escape cancels.
**Publish both apps** creates a single boolean marker for this build, after
checking the current identity and the Firestore permissions again. Both apps
will select the new UI on their next load. There is no client-side undo.
No marker is created by sign-in, installation, updates or preview.

The dedicated rules in `tools/interface-release-rules.mjs` use Firebase's
verified email and direct sign-in provider. They exclude practice sessions,
other admins and unverified tokens. A signed-out refusal and an authorised
server read of an absent capability document are required. A published
marker must match the exact path and schema. An unavailable service, a
denied read or a missing policy leaves the previous interface in place.
Do not reuse a marker for a later release. The app source is public, so
this is an account rollout for the hosted sites, not a place for secrets.

## Using the updated portal

The screen theme in `portal-ui.css` covers the public entry pages as well as the
signed-in portal. It preserves the print styles and the sidebar motion preference.
`portal-ui.js` groups the original controls into native disclosures. Use Find a tool
(or Cmd/Ctrl K outside an editor) to search the current sidebar. The finder and
Community shortcuts follow role visibility, live layout changes, and renames.
Both activate the original control, so the page guards still apply. In an
embedded app, select its title for the description, reload and new-tab actions.
The assistant starts beside the subject switcher to leave the app unobstructed.
An existing drag position takes precedence.

For review, check an admin, an employee and a student with sample data. Hide a
page and rename another in the sidebar layout. Check both the finder and shortcuts
again. Try the editor's import and preview menus, a question with a secondary
topic and marking guide, bank list and grid filters, and the worksheet layout
options at phone and desktop widths. In the bank list, Preview and Edit stay
beside each question. More contains Duplicate, Delete and, for authors, the
summary sheet and whiteboard actions. The grid keeps its selection shortcuts.
Verify that closing a disclosure preserves its fields and that a blocking
dialog prevents the finder shortcut.

`interface-studio.mjs` is shared verbatim with the other subject. Keep the two
copies in sync. Motion preferences remain per subject and browser tab.
Changing accounts during private review reloads the page.

Run the local checks with this command.

```sh
node --test tools/interface-{studio,release,release-rules}-tests.mjs
```
