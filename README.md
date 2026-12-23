<p align="center"><img src=".wordpress-org/icon-256x256.png" alt="" width="88"></p>

<h1 align="center">Axle Block Restore</h1>

<p align="center">
  <a href="https://try.axlewp.com/axle-block-restore"><img src="https://img.shields.io/badge/Try%20in-WordPress%20Playground-3858e9?logo=wordpress&logoColor=white" alt="Try in WordPress Playground"></a>
  <a href="https://github.com/aryanjasala/axle-block-restore/releases/latest"><img src="https://img.shields.io/github/v/release/aryanjasala/axle-block-restore?label=release&color=2271b1" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/WordPress-6.6%2B-3858e9?logo=wordpress&logoColor=white" alt="WordPress 6.6+">
  <img src="https://img.shields.io/badge/PHP-7.4%2B-777bb4?logo=php&logoColor=white" alt="PHP 7.4+">
  <a href="LICENSE.md"><img src="https://img.shields.io/badge/license-GPL--2.0--or--later-blue" alt="License: GPL-2.0-or-later"></a>
  <br>
  <a href="https://github.com/aryanjasala/axle-block-restore/actions/workflows/phpcs.yml"><img src="https://github.com/aryanjasala/axle-block-restore/actions/workflows/phpcs.yml/badge.svg" alt="PHPCS"></a>
  <a href="https://github.com/aryanjasala/axle-block-restore/actions/workflows/phpstan.yml"><img src="https://github.com/aryanjasala/axle-block-restore/actions/workflows/phpstan.yml/badge.svg" alt="PHPStan"></a>
  <a href="https://github.com/aryanjasala/axle-block-restore/actions/workflows/unit-tests.yml"><img src="https://github.com/aryanjasala/axle-block-restore/actions/workflows/unit-tests.yml/badge.svg" alt="Unit tests"></a>
  <a href="https://github.com/aryanjasala/axle-block-restore/actions/workflows/e2e-tests.yml"><img src="https://github.com/aryanjasala/axle-block-restore/actions/workflows/e2e-tests.yml/badge.svg" alt="E2E tests"></a>
  <a href="https://github.com/aryanjasala/axle-block-restore/actions/workflows/plugin-check.yml"><img src="https://github.com/aryanjasala/axle-block-restore/actions/workflows/plugin-check.yml/badge.svg" alt="Plugin Check"></a>
</p>

<p align="center">Restore a single block from an old revision instead of rolling back the whole post.</p>

<p align="center">
  <img src=".github/media/demo.gif" alt="Bringing one paragraph back to an older version after a look at the changes, then restoring a deleted paragraph" width="880">
</p>

---

WordPress revisions are all or nothing. If someone deleted a paragraph last week and the post has been edited ten times since, restoring the revision brings the paragraph back and throws away the ten edits. Axle Block Restore works inside the editor and restores single blocks, with all their settings, as a normal undoable change.

> [!NOTE]
> Free and open source under the GPL. No pro version, no upsells, no ads in wp-admin, no tracking. And it stays that way.
>
> Part of [Axle](https://axlewp.com/) by AryanX, a family of free plugins for running WordPress sites safely.

## Features

- **Block menu > Restore from a revision…**: that block's versions in each revision, best match first
- **Editor menu > Restore blocks from a revision** (in **Panels** from WordPress 7.2), also in the document sidebar's Summary panel: every block marked *Same as now*, *Changed since* or *Not in the post now*
- **Removed since the last save**: the sidebar counts blocks with text you removed since the last save, the Removed blocks view lists them first, and a save that removes a whole section offers it back. No revisions needed
- **Restore it here** puts a deleted block back where it was
- **Show changes** highlights the words that differ from the current block
- **Find text in old revisions** searches every revision and jumps to the block that had it
- Revision authors, difference counts, autosaves labelled, arrow-key navigation
- Any block, including blocks from other plugins and blocks inside groups and columns
- Ctrl+Z undoes a restore, and a published post does not change until you update it (on your own draft, autosave can save the restore into the draft)
- **Restore content only** and **Restore styling only** for one block, with the changes preview following the choice
- Groups and columns come back with everything inside, in one undo step. The list counts what differs inside, and can restore one inner block
- Works in the Site Editor on templates, template parts and synced patterns
- **Removed blocks** view lists blocks that were in the last 20 revisions and are gone now, newest removal first, with who saved the revision, a preview, and where to put each back
- **Another post** view copies a block from any post or page you can edit, from its current version or one of its revisions
- **Block history**: select a block and see every version it had, newest first, with who saved it, when, and the words that changed. Removed and added back are shown as such
- **Insert below as a copy** next to every restore, so you can compare the old version with the current block before you choose. The copy gets new IDs and never repeats an anchor
- After a restore a notice offers **Undo**, and for a copy also **Compare**, which scrolls to the new block
- **Unsaved work from other people**: a colleague's autosave appears in the window with its age, for people who may edit other people's posts. Any block in it can be restored or inserted as a copy
- **Footnotes come back with their paragraph**: restoring a block that has footnotes also brings the note text, which lives in the post's meta, and never changes a note the post already has
- **Unsaved work, site-wide**: a Dashboard widget, a REST route and `wp axle-block-restore unsaved` list every post with an autosave newer than its last save, with who and how long ago, and a link that opens the restore window on it
- **Unsaved work reminder**: a person who opts in on their profile gets one short email a day at most, listing their own autosaves that are newer than the post and at least a day old, with a link that opens the restore window
- **Anchor guard**: when you remove or rename an anchor that other pages link to, the editor names those pages before you save, and offers the anchor back
- **Dead anchors**: a daily check, a Site Health test, `wp axle-block-restore dead-anchors` and a read-only ability name every link on the site whose `#anchor` is gone from the page it points at, with the page that holds the link
- **A link that opens a block's history** (`post.php?post=12&action=edit&axle-block-restore=history&revision=345&path=2`) for other plugins to use
- The window's title follows the tab, and **Preview** comes first in every entry. Copies never share a Note thread with the original
- Command palette: Restore blocks from a revision, Restore selected block from a revision, Show history of selected block, Find text in old revisions, Show removed blocks
- WP-CLI (`wp axle-block-restore`) to find and restore blocks, read-only abilities for agents (list revisions, find deleted or changed text, read the history of a block), and a Site Health test for post types that keep no revisions

## Install

1. Download `axle-block-restore.zip` from the [latest release](https://github.com/aryanjasala/axle-block-restore/releases/latest).
2. In WordPress, go to **Plugins > Add New Plugin > Upload Plugin**, choose the zip and activate it.

Or with WP-CLI:

```sh
wp plugin install https://github.com/aryanjasala/axle-block-restore/releases/latest/download/axle-block-restore.zip --activate
```

Needs WordPress 6.6+ and PHP 7.4+. To try it first, [try.axlewp.com/axle-block-restore](https://try.axlewp.com/axle-block-restore) opens a private WordPress in your browser with the latest release and some demo content. Nothing to install.

## Quick look

Select a block, open its menu (⋮) and choose **Restore from a revision…**. The closest older version is marked **Best match**, and **Show changes** shows exactly what a restore would change before you click **Replace current block**.

There is no build step and nothing is stored: revisions are read through the REST API with `_fields=content.raw`, so the server never renders them just to list them.

## Screenshots

<table>
  <tr>
    <td width="50%" valign="top"><img src=".wordpress-org/screenshot-1.png" alt="Restoring a deleted paragraph from a revision"><br><sub>Restoring a deleted paragraph from a revision</sub></td>
    <td width="50%" valign="top"><img src=".wordpress-org/screenshot-2.png" alt="Picking an earlier version of one block, with its changes highlighted"><br><sub>Picking an earlier version of one block, with its changes highlighted</sub></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src=".wordpress-org/screenshot-3.png" alt="Finding deleted text across revisions"><br><sub>Finding deleted text across revisions</sub></td>
    <td width="50%" valign="top"><img src=".wordpress-org/screenshot-4.png" alt="Restoring a block of a template part in the Site Editor"><br><sub>Restoring a block of a template part in the Site Editor</sub></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src=".wordpress-org/screenshot-5.png" alt="Restoring a group, with what differs inside it"><br><sub>Restoring a group, with what differs inside it</sub></td>
    <td width="50%" valign="top"><img src=".wordpress-org/screenshot-6.png" alt="The history of one block: each version, who saved it, when, and the words that changed"><br><sub>The history of one block: each version, who saved it, when, and the words that changed</sub></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src=".wordpress-org/screenshot-7.png" alt="A colleague's unsaved work, listed first in the revision list, with its age"><br><sub>A colleague's unsaved work, listed first in the revision list, with its age</sub></td>
  </tr>
</table>

## Documentation

| Doc | What it covers |
| --- | --- |
| [Reference](docs/REFERENCE.md) | How matching works, the scripts, and the REST field |
| [Development](docs/DEVELOPMENT.md) | Local setup, commands and tests |
| [Contributing](docs/CONTRIBUTING.md) | Pull requests, required checks and PR titles |
| [Releasing](docs/RELEASING.md) | How merged pull requests become releases |
| [Security](docs/SECURITY.md) | Reporting a vulnerability |
| [readme.txt](readme.txt) | What WordPress.org shows, with the FAQ and changelog |

## Project structure

```
axle-block-restore.php     plugin header and PSR-4 autoloader
src/
├── Plugin.php            registers the services, lists supported post types
├── Abilities.php         read-only abilities for agents
├── BlockRevisions.php    finds blocks in revisions and puts one back, for WP-CLI and the abilities
├── Autosaves.php         other people's autosaves: who may see them, the list route
├── Footnotes.php         footnotes that come back with a restored block
├── Unsaved.php           unsaved work across the site: widget and route
├── Reminders.php         the daily unsaved work reminder
├── RemindersProfile.php  the opt-in checkbox on the profile
├── RemindersPrivacy.php  privacy text, exporter and eraser for the reminder
├── Anchors.php           the anchor link index and its route
├── DeadAnchors.php       links whose anchor is gone
├── DeepLink.php          renames revision to axle-revision on history links
├── Request.php           reads the history link's query arguments
├── Timeline.php          the history of one block, in PHP
├── Cli/Command.php       wp axle-block-restore
├── Health/               Site Health tests
├── Editor/Assets.php     loads the editor scripts
└── Rest/                 author name on revisions, search of posts to copy from
assets/
├── js/matching.js        matching, diff and search (no WordPress dependency)
├── js/components.js      the restore window
├── js/index.js           the menu entries
└── editor.css
tests/
├── Unit/                 PHPUnit
├── js/                   Node unit tests
└── e2e/                  Playwright specs and the Docker site
.wordpress-org/           screenshots
docs/                     reference, development, contributing, releasing
```

## More free plugins

Small plugins that each fill one gap in WordPress, all free with no pro version. Try them all together at [demo.axlewp.com](https://demo.axlewp.com/).

| | Plugin | What it does |
| --- | --- | --- |
| <img src="https://raw.githubusercontent.com/aryanjasala/axle-page-template-usage/main/.wordpress-org/icon-128x128.png" alt="" width="32"> | [Axle Page Template Usage](https://github.com/aryanjasala/axle-page-template-usage) | See which template every page uses, and fix the pages on a missing template |
| <img src="https://raw.githubusercontent.com/aryanjasala/axle-staging-guard/main/.wordpress-org/icon-128x128.png" alt="" width="32"> | [Axle Staging Guard](https://github.com/aryanjasala/axle-staging-guard) | Stops staging copies from emailing real people or getting indexed, and can block live API calls |
| <img src="https://raw.githubusercontent.com/aryanjasala/axle-category-tag-trash/main/.wordpress-org/icon-128x128.png" alt="" width="32"> | [Axle Category & Tag Trash](https://github.com/aryanjasala/axle-category-tag-trash) | A trash for categories, tags and custom terms, with undo and full restore |
| <img src="https://raw.githubusercontent.com/aryanjasala/axle-read-only-mode/main/.wordpress-org/icon-128x128.png" alt="" width="32"> | [Axle Read-Only Mode](https://github.com/aryanjasala/axle-read-only-mode) | Read-only mode for WordPress during migrations and deploys |
| <img src="https://raw.githubusercontent.com/aryanjasala/activity-log-with-undo/main/.wordpress-org/icon-128x128.png" alt="" width="32"> | [Activity Log with Undo](https://github.com/aryanjasala/activity-log-with-undo) | An activity log where every change you can reverse has an Undo button |
| <img src="https://raw.githubusercontent.com/aryanjasala/axle-agent-approvals/main/.wordpress-org/icon-128x128.png" alt="" width="32"> | [Axle Agent Approvals](https://github.com/aryanjasala/axle-agent-approvals) | Hold risky AI agent calls for approval, preview what they change, and roll back a session |
| <img src="https://raw.githubusercontent.com/aryanjasala/axle-ai-guard/main/.wordpress-org/icon-128x128.png" alt="" width="32"> | [Axle AI Guard](https://github.com/aryanjasala/axle-ai-guard) | See and control every AI call your plugins make: cost, data sent, budgets and a kill switch |
| <img src="https://raw.githubusercontent.com/aryanjasala/axle-config-sync/main/.wordpress-org/icon-128x128.png" alt="" width="32"> | [Axle Config Sync](https://github.com/aryanjasala/axle-config-sync) | Keep settings in git, diff them against the live site, apply with a preview and undo |
| <img src="https://raw.githubusercontent.com/aryanjasala/axle-leftovers/main/.wordpress-org/icon-128x128.png" alt="" width="32"> | [Axle Leftovers](https://github.com/aryanjasala/axle-leftovers) | Find what deleted plugins and themes left behind, see who owns it and why, and clean it up with undo |
| <img src="https://raw.githubusercontent.com/aryanjasala/axle-license-tracker/main/.wordpress-org/icon-128x128.png" alt="" width="32"> | [Axle License Tracker](https://github.com/aryanjasala/axle-license-tracker) | See which premium plugins are licensed, which lapsed and stopped getting updates, and what renews when |
| <img src="https://raw.githubusercontent.com/aryanjasala/axle-review/main/.wordpress-org/icon-128x128.png" alt="" width="32"> | [Axle Review](https://github.com/aryanjasala/axle-review) | Share drafts through private links, collect outside feedback as block Notes, and know when an approval is out of date |
| <img src="https://raw.githubusercontent.com/aryanjasala/axle-runtime-doctor/main/.wordpress-org/icon-128x128.png" alt="" width="32"> | [Axle Runtime Doctor](https://github.com/aryanjasala/axle-runtime-doctor) | Check OPcache coverage, the object cache, PHP support and limits, cron and more, with the fix for your host |
| <img src="https://raw.githubusercontent.com/aryanjasala/axle-sessions/main/.wordpress-org/icon-128x128.png" alt="" width="32"> | [Axle Sessions](https://github.com/aryanjasala/axle-sessions) | See every device signed in, sign out one, and limit sessions per role |
| <img src="https://raw.githubusercontent.com/aryanjasala/axle-smoke-test/main/.wordpress-org/icon-128x128.png" alt="" width="32"> | [Axle Smoke Test](https://github.com/aryanjasala/axle-smoke-test) | Check key pages after every update or deploy, see what broke and roll it back |
| <img src="https://raw.githubusercontent.com/aryanjasala/axle-trash/main/.wordpress-org/icon-128x128.png" alt="" width="32"> | [Axle Trash](https://github.com/aryanjasala/axle-trash) | Templates, patterns, navigation menus, fonts and deleted users go to a trash first, with their original ID |
| <img src="https://raw.githubusercontent.com/aryanjasala/block-doctor/main/.wordpress-org/icon-128x128.png" alt="" width="32"> | [Block Doctor](https://github.com/aryanjasala/block-doctor) | Scan the site for broken blocks and fix them in bulk, with undo. See which posts use each block before you switch a plugin off |
| <img src="https://raw.githubusercontent.com/aryanjasala/block-theme-ops/main/.wordpress-org/icon-128x128.png" alt="" width="32"> | [Block Theme Ops](https://github.com/aryanjasala/block-theme-ops) | Find Site Editor changes that override your theme files, merge a theme update into them, reset them, send them to Git, move them to another site or lock them |
| <img src="https://raw.githubusercontent.com/aryanjasala/role-right-sizer/main/.wordpress-org/icon-128x128.png" alt="" width="32"> | [Role Right-Sizer](https://github.com/aryanjasala/role-right-sizer) | Recommends the smallest role each user needs, from what they actually do |
| <img src="https://raw.githubusercontent.com/aryanjasala/update-rehearsal/main/.wordpress-org/icon-128x128.png" alt="" width="32"> | [Update Rehearsal](https://github.com/aryanjasala/update-rehearsal) | Try plugin, theme, core and PHP updates, a new plugin, or life without one, on a disposable copy of your site in WordPress Playground first |

## License

Copyright Aryan Jasala. Licensed under [GPL-2.0-or-later](LICENSE.md).
