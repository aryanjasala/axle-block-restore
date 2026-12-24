=== Axle Block Restore ===
Contributors: aryanjasala
Tags: revisions, restore, undo, block editor, gutenberg
Requires at least: 6.6
Tested up to: 7.2
Requires PHP: 7.4
Stable tag: 3.6.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Deleted a paragraph last week? Bring back that one block from a revision and keep every edit made since.

== Description ==

WordPress revisions are all or nothing. If someone deleted a paragraph last week and the post has been edited ten times since, "Restore This Revision" brings the paragraph back but throws away the ten edits. The usual workaround is copying text out of the revisions screen by hand, which loses the block's formatting and settings.

Axle Block Restore works inside the block editor and restores single blocks, with all their settings.

Part of [Axle](https://axlewp.com/) by AryanX, a family of free plugins for running WordPress sites safely.

**Restore one block to an earlier version**

1. Select the block and open its menu (⋮).
2. Choose **Restore from a revision…**
3. Pick a revision. You see the versions of that block in it, best match first.
4. Click **Replace current block**, or **Insert below as a copy** to put the old version next to the current one and compare them.

**See every version of one block**

To see who changed a paragraph and what it said last month, select the block, open its menu (⋮) and choose **Block history**. You see only the revisions where that block changed, newest first, with who saved each one, when, and the words that changed. A block that was removed and added back shows both. From any entry you can preview that version, restore it, insert it below as a copy, or copy it to paste into another post. Long histories load a page of revisions at a time, with a count, and stop at 200 revisions until you ask to look further back.

**Put a version next to the current block**

Every restore has **Insert below as a copy**. The old version goes under the current block, with new IDs and no repeated anchor, so you can compare the two and keep the better one. After a restore a notice offers **Undo**, and after a copy also **Compare**, which scrolls to the new block.

**Bring back a deleted block**

1. Click **Restore blocks from a revision** in the Summary panel of the document sidebar, or choose it in the editor's main menu (⋮ at the top right; from WordPress 7.2 it is in the **Panels** submenu).
2. Pick a revision. Its blocks are labelled **Not in the post now**, **Changed since** or **Same as now**.
3. Click **Restore it here** to put a deleted block back where it was.

**Catch a deletion before it sticks**

While you edit, the document sidebar says how many blocks with text you removed since the last save, with **Show them**. They are listed first under **Removed blocks**, each with **Put it back where it was**. This works from the editor's own copy of the last save, so it needs no revisions. If a save removes a whole section (three or more blocks with text, 100 words, or a block with an anchor), a notice after the save offers them back. Short lines you delete in normal editing never trigger it.

**Find text you deleted**

Type a few words into "Find text in old revisions". Every block that contained them is listed, with how many revisions it appears in. Click one to jump to it.

**See what was removed recently**

Open the editor menu, choose **Restore blocks from a revision**, then the **Removed blocks** tab (or run "Show removed blocks" from the command palette). It lists every block, top level or nested, that was in the newest 20 revisions and is gone now, newest removal first, with who saved the last revision that had it, when, and a preview. **Put it back where it was** returns it next to its old neighbours (or inside its old group), and **Insert below the selected block** or **Insert at the end** put it elsewhere. A block that stayed gone for many revisions is listed once, and one that was only edited is not listed.

**Copy a block from another post**

The **Another post** tab searches the posts and pages you can edit. Pick one, choose its current version or one of its revisions, and insert any of its blocks below the selected block or at the end. Only posts you can edit are offered, and the server checks that as well.

**Pick up a colleague's unsaved work**

WordPress keeps one autosave per person per post, and only that person is told about it. If a colleague's laptop died halfway through an edit, their text is in the database and you cannot see it. If you can edit other people's posts, the revision list starts with **Unsaved work from other people**: one row for each person who left an autosave on this post, with their name and how long ago. Pick a row and restore any block from it, or insert it below as a copy. An autosave is replaced the next time its author edits, so the window says so. People who cannot edit other people's posts see no name, no text and no count.

**Footnotes come back with their paragraph**

A footnote in a paragraph is only a marker. The text of the note is kept in the post's own data, so a paragraph put back from an old revision used to show an empty note. Now the note text comes back with the block. A note the post already has is never changed, and a snackbar says how many came back.

**See all unsaved work in one place**

The Dashboard has an **Unsaved work** widget. It lists every post with an autosave newer than the post's last save, with who left it and how long ago. Click one to open the post with the restore window on that autosave. You always see your own unsaved work on posts you can edit. You only see other people's if you may edit other people's posts, and nobody else gets a name, a title or a count. `wp axle-block-restore unsaved` lists the same.

**Get a reminder about work you forgot to save**

If you tick **Email me when I leave unsaved work on a post** in your profile, you get one short email a day at most, listing your own autosaves that are newer than the post and at least a day old. Each line has a link that opens the post with the restore window on that autosave. You are mailed about an autosave once, until you work on it again. Nobody gets mail unless they opt in. `wp axle-block-restore remind --dry-run` shows who would get one.

**Know who links to an anchor before you remove it**

If you remove or rename a block's anchor and other pages link to it (`/about/#team`), the editor names those pages before you save, and offers **Put the anchor back**. Links that end in an anchor are noted when a post is saved, so nothing scans your whole site while you edit.

**Find links that jump to nothing**

Once a day the plugin checks every link on your site that ends in an anchor (`/pricing/#plans`) against the anchors that page has now. A link whose anchor is gone opens the page at the top and nobody notices. Site Health lists them, with a link to edit the page that holds each, and `wp axle-block-restore dead-anchors` prints the full list. You only see links on pages you may edit. Nothing is changed for you: the list is yours to fix. Some themes add anchors to headings when the page is shown; developers can add those with a filter.

**A link that opens a block's history**

Other tools can link straight to a change: `post.php?post=12&action=edit&axle-block-restore=history&revision=345&path=2` opens the editor on that revision, with the block's history showing. The parameters are in the plugin's reference on GitHub.

**Restore only the content, or only the styling**

With one block selected, each older version also has **Restore content only** (the words, links and inner blocks, keeping the block's current colours, fonts, spacing and layout) and **Restore styling only** (the old look, keeping what the block says now). An option that would change nothing is greyed out, and "Show changes" shows what the option you pick would change.

**Restore a whole group in one step**

A group, columns or any block with inner blocks comes back with everything inside it, and one Ctrl+Z undoes it. When the group still exists, the list shows what differs inside it (blocks added, removed and changed) and lets you restore one inner block without touching the rest.

**In the Site Editor and the command palette**

Templates, template parts and synced patterns have revisions too, and the same two menu entries work on them. A block inside a template part restores from the part's own revisions. The command palette (Ctrl+K, ⌘K) has "Restore blocks from a revision", "Restore selected block from a revision", "Show history of selected block", "Find text in old revisions" and "Show removed blocks".

Every restore is a normal edit: press Ctrl+Z (⌘Z on a Mac) to undo it. A published post does not change until you update it. WordPress autosaves the edit like any other, and on your own draft the autosave can save it into the draft.

* "Show changes" highlights the words that differ between the block now and its old version.
* Previews show each block as it looked in that revision.
* Each revision shows who saved it and how many blocks differ from now. Autosaves are labelled, and the window opens on the newest revision that differs.
* Works with any block, including blocks from other plugins, and with every post type that has revisions.
* Revisions are loaded without rendering them on the server, so posts with many revisions open quickly.
* For developers and agents: WP-CLI commands (`wp axle-block-restore`) that find and restore blocks, read-only abilities that list revisions, find text, read the history of a block, list your unsaved work, list the pages that link to an anchor and list links to anchors that are gone, and Site Health tests for post types that keep no revisions, for the anchor index and for links to anchors that are gone.

No settings, apart from the reminder checkbox on each person's profile. What it stores: a small note of which posts link to an anchor of which other posts, kept as hidden post meta, the result of the last check for links to anchors that are gone, a few options that track the background jobs, a short-lived cache for the Unsaved work widget, and, for people who turned the reminder on, that choice and the posts they were reminded about, kept as user meta. All of it is removed when you delete the plugin, and the choice is part of WordPress's personal data export and erase tools.

Free and open source under the GPL. No pro version, no upsells, no ads in wp-admin, no tracking. And it stays that way.

**Try it before you install.** [try.axlewp.com/axle-block-restore](https://try.axlewp.com/axle-block-restore) opens a private WordPress in your browser with this plugin and some demo content.

**Every hook** is in the [guide on axlewp.com](https://axlewp.com/docs/axle-block-restore/).

== Frequently Asked Questions ==

= I deleted a block by mistake. Can I get it back? =

Yes, if it is in a revision, or, while the editor is still open, in its copy of the last save. Open "Restore blocks from a revision" in the document sidebar, pick a revision and click "Restore it here". The Removed blocks tab lists blocks that were in the newest 20 revisions, by default, and are gone now. If revisions are turned off and the post has already been saved and reloaded, there is usually nothing to restore from.

= Can I see a colleague's autosave that never got saved? =

Yes, if you can edit other people's posts and the autosave is newer than the last save of the post. The revision list starts with unsaved work from other people, and you can restore blocks from it. An autosave is replaced the next time its author edits.

= Will restoring from a revision throw away what I have typed since? =

No. A block restore is a normal edit inside the editor. It replaces or adds only the block you choose, and its footnotes, and you can undo it with Ctrl+Z. It is saved like any other edit, so a published post does not change until you update it.

= Can I keep both versions and compare them? =

Yes. "Insert below as a copy" puts the old version under the current block, and "Show changes" highlights the words that differ.

= How does it find "the same block" in an old revision? =

Blocks have no permanent ID between saves, so it compares blocks of the same type, preferring the one at the same position and with the most words in common. You can always pick a different version from the list.

= Where is the option? I can't see it. =

It appears in the block editor for post types that keep revisions, such as posts and pages: in the Summary panel of the document sidebar, in each block's menu (⋮), in the editor's main menu (from WordPress 7.2 under **Panels**), and in the command palette. If revisions are turned off for the site (`WP_POST_REVISIONS` set to `false`), there is nothing to restore from.

= Does it work in the Site Editor? =

Yes, for templates, template parts and synced patterns. A template or template part that still comes from the theme's files has no revisions until you save it once. In a template, WordPress locks the blocks of a template part to content editing, so their block menu has no restore item: choose **Edit original** on the part, or use the command palette.

= How does Block history know which block is which? =

Blocks have no permanent ID between saves, so it follows the block from the newest revision to the oldest. In each revision it takes the identical block of the same type, or else the block of that type with the most words in common. A block that only moved has no entry for the move. If a paragraph was split in two, each half shows the history of the original. Developers can change how alike two versions must be with the `axleBlockRestore.historySimilarity` filter.

= How far back does Block history look? =

At the newest 200 revisions, a page at a time, then it offers **Look further back**. Developers can change that with the `axleBlockRestore.historyRevisions` filter. Agents and WP-CLI read up to 200 revisions by default, which the `axle_block_restore_history_max_revisions` filter changes.

= How far back does the removed blocks list look? =

At the newest 20 revisions. Developers can change that with the `axleBlockRestore.removedRevisions` filter. A block you only edited is not "removed": it has to have no block of the same type with similar words left in the post. A rewritten block is listed with the label **Rewritten since**.

= Will it nag me every time I delete something? =

No. The sidebar only counts blocks with at least five words, or an anchor, and the notice after a save only shows when that save removed three or more of them, 100 words, or a block with an anchor. Developers can change both with the `axleBlockRestore.sinceSaveMinWords` and `axleBlockRestore.removedOnSaveNotice` filters, or turn the whole thing off with `axleBlockRestore.sinceSaveEnabled`.

= Does it work in locked templates? =

Yes, partly. Where a template is locked, or a block only allows some blocks inside it, WordPress refuses a new block, so replacing a whole block or inserting a copy is refused there: the window stays open and says that nothing changed. **Restore content only** and **Restore styling only** change the block where it is, which a lock allows.

= Are footnotes restored along with the paragraph? =

Yes. When a block with footnotes is restored, inserted as a copy or copied from another post, the notes it refers to are read from the revision it came from and added to the post. A note the post already has is left as it is. Only post types that have footnotes are touched. There is a filter to turn it off.

= Who sees the Unsaved work widget? =

Anybody who can edit posts sees their own unsaved work on posts they can edit. Other people's autosaves are listed only to people who may edit other people's posts, the same rule as in the restore window. Everybody else sees no name, no title and no count. Only autosaves from the last 30 days are looked at.

= Does the anchor guard slow down the editor or my site? =

No. It does not scan your posts while you edit. Each saved post notes the anchor links it contains, and the editor asks for the few notes about the anchor you changed. The first time, the notes for existing posts are built in the background in small batches. If WP-Cron does not run on your site, run `wp axle-block-restore anchors-index`. Site Health tells you while the index is not finished.

= Does the WP-CLI restore change the rest of the post? =

No. Without `--user`, WP-CLI saves the rest of the post as it is. With `--user`, that person's rights apply, as in the editor: for someone who may not post unfiltered HTML, WordPress filters the whole post.

= Who can copy blocks from another post? =

Only posts the person can edit are searched and listed, and the server checks permission on every post, so titles of other people's posts never reach someone who cannot edit them. Turn the feature off, or limit the post types, with the `axle_block_restore_copy_post_types` filter.

= What counts as content, and what as styling? =

Attributes with `role: content` in a block's `block.json`, and text read from the block's markup, are content. The listed style attributes (`style`, `className`, `align`, `layout`, colours, font size and family, gradient, border colour) and any other setting count as styling. Developers can change this with the `axleBlockRestore.attributeRole` filter, described in the reference.

== Screenshots ==

1. Restoring a deleted paragraph from a revision.
2. Picking an earlier version of one block, with its changes highlighted.
3. Finding deleted text across revisions.
4. Restoring a block of a template part in the Site Editor.
5. Restoring a group, with what differs inside it.
6. The history of one block: each version, who saved it, when, and the words that changed.
7. A colleague's unsaved work, listed first in the revision list, with its age.

== Changelog ==

= 3.6.0 =
* New: name the plugin it works well with above the footer

= 3.5.0 =
* New: email people about unsaved work they forgot
* New: find links that jump to an anchor that is gone
* Fix: no empty links in the unsaved work widget
* Fix: show when another person's autosave was last written
* Fix: drop inline note marks from a restored copy
* Fix: read a block history with less memory
* Fix: look an address up once while links are indexed
* Fix: list only the real anchors of the post asked about
* Fix: rebuild the anchor index when post types change
* Fix: say so when the anchor check could not finish
* Fix: warn about menu links when an anchor is removed
* Fix: stop the unsaved work widget scanning every revision
* Fix: show your own unsaved work on a busy site

= 3.4.0 =
* New: footnotes, unsaved work and an anchor guard

= 3.3.1 =
* Fix: make two strings translate correctly

= 3.3.0 =
* New: catch blocks removed since the last save, and open the restore window from the document sidebar
* Fix: tell the truth about every restore and restore the right block
* Fix: open the phone toolbar's Axle menus from the bar's edge
* Fix: match WordPress core layout on every screen size

= 3.2.0 =
* Fix: meet WordPress.org guidelines
* New: pick up unsaved work and open a block's history from a link
* New: see every version of a block and insert old versions as copies

= 3.1.0 =
* New: show recently removed blocks and copy blocks from another post
* New: restore blocks in the Site Editor, from the command palette, and by content or styling

= 3.0.0 =
* Changed (breaking change): rename to Axle Block Restore for WordPress.org
* Fix: keep the selected revision's details readable

= 2.0.1 =
* Fix: load revision content on WordPress 6.6 to 6.9

= 2.0.0 =
* Changed (breaking change): rename to Axle Block Restore for WordPress.org

= 1.3.0 =
* Fix: make the abilities visible to MCP agents
* New: add abilities so AI agents can find deleted blocks and restore one block from a revision

= 1.2.0 =
* New: add PHP and JavaScript hooks for post types, which blocks can be restored, and each restore
* Fix: make the restore window translatable and keyboard friendly

= 1.1.0 =
* New: search old revisions for text.
* New: "Show changes" word-level diff between the current block and an old version.
* New: revision list shows the author and the number of differences, and works with the arrow keys.
* Rewritten as PSR-4 classes and separate scripts; the matching logic has unit tests.

= 1.0.0 =
* First release.
