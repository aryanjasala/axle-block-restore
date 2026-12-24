# Reference

## Finding "the same block"

Blocks have no permanent ID between saves. For the selected block, every block of the same type in the revision is a candidate, scored by:

- **1** if it sits at the same position (the same path of indexes from the top, so nested blocks count)
- plus its word similarity to the current block (Jaccard similarity of the word sets, from 0 to 1)

The highest score is marked **Best match**. Candidates identical to the current block are hidden unless you ask for them.

For the whole post, each top-level block in the revision is found again in the post now, never compared with whatever sits at its old position. Identical blocks pair first, in order (so blocks added or removed elsewhere do not shift the rest), then identical blocks that moved. Between two identical neighbours, a block of the same type pairs when it shares at least half of its words, or a fifth of them at the same place in that stretch (a block with no text only at the same place). Last, an edited block that moved further pairs when it shares at least half of its words. Each block now pairs once at most. A block is then **Same as now**, **Changed since** (compared with, and replaced over, the block it paired with), or **Not in the post now**. **Restore it here** puts a missing block after its nearest earlier neighbour that is still there, else before the nearest later one. The thresholds follow `axleBlockRestore.historySimilarity`. The count next to each revision is its blocks that differ or are gone, plus the blocks added since.

## Scripts

There is no build step. The scripts use the `wp.*` globals WordPress already loads. They load in the post editor for post types with revisions, and in the Site Editor for templates, template parts, synced patterns and anything else that has revisions.

| Script | Job |
| --- | --- |
| `assets/js/matching.js` | Block text, similarity ranking, pairing a revision's blocks with the post now, word diff, revision search, attribute roles, partial restores, the inner block comparison, the removed blocks list with the position a block goes back to, the block history timeline, and unique anchors for copies. No WordPress dependency, so it is unit tested in Node |
| `assets/js/components.js` | The restore window, built on `wp.components` and `wp.blockEditor`, and the lookup of which entity a block belongs to |
| `assets/js/index.js` | The menu entries (`BlockSettingsMenuControls` for **Restore from a revision…** and **Block history**, `PluginMoreMenuItem`) and the command palette entries |
| `src/DeepLink.php` | Renames `revision` to `axle-revision` on history links, so core's own revisions view does not open |
| `src/Autosaves.php` | Who may see other people's autosaves, and the list route. One place decides, so the editor and WP-CLI agree. The abilities leave other people's autosaves out |
| `src/BlockRevisions.php` | Finds blocks in revisions, reads the history of one block, and puts one back. WP-CLI uses all of it; the abilities only read |
| `src/Timeline.php` | The same block history in PHP, for the `block-history` ability and the `history` command. No database access, so it is unit tested without WordPress |

The window uses core components only (`Modal`, `Card`, `PanelBody`, `Button`, `Notice`, `Spinner`, `Badge`). `assets/editor.css` holds layout and nothing else.

## Site Editor

Both entry points work in the Site Editor: the block menu (**Restore from a revision…**) and the editor menu (**Restore blocks from a revision**, in the **Panels** submenu from WordPress 7.2). Revisions come from the entity being edited:

| Editing | Revisions from | Capability |
| --- | --- | --- |
| A template | `/wp/v2/templates/<theme>//<slug>/revisions` | `edit_theme_options` |
| A template part | `/wp/v2/template-parts/<theme>//<slug>/revisions` | `edit_theme_options` |
| A synced pattern | `/wp/v2/blocks/<id>/revisions` | `edit_posts` |
| A post or page | `/wp/v2/<type>/<id>/revisions` | the type's `edit_posts` |

A block inside a template part, opened from a template, restores from the template part's own revisions, and the change lands in the part, not in the template. In a template, core locks the blocks of a part to content editing, so their block menu has no restore item: use the command palette, or choose **Edit original** and use the menu there.

A template or template part that still comes from the theme's files has no revisions until it is saved once. The window says so.

The REST routes check permissions themselves. The plugin only loads its scripts for a user who has the capability, and does not add anything the revisions endpoints would not show.

## Restoring part of a block

With one block selected, each older version has up to four actions:

| Action | Does |
| --- | --- |
| **Replace current block** | The old block, whole |
| **Restore content only** | The old content attributes and inner blocks. The block keeps its current style attributes, `className`, layout, colours, typography and spacing |
| **Restore styling only** | The old style attributes. The block keeps its current content and inner blocks |
| **Insert below as a copy** | The old block next to the current one, with new IDs and no repeated anchor, so you can compare them. See Insert below as a copy |

A partial restore is disabled, with a note, when it would change nothing. **Show changes** and **Preview** follow the option picked under "Show changes for": the words that change, the settings that change (`fontSize`, `className`, and so on), and the block as it would look.

Each attribute is **content**, **style** or **keep**:

- `lock` and `metadata` are **keep**. A partial restore never touches them.
- `style`, `className`, `align`, `layout`, `backgroundColor`, `textColor`, `fontSize`, `fontFamily`, `gradient` and `borderColor` are **style**, whatever their `block.json` says.
- An attribute with `role: content` in `block.json` (core's own metadata), or a text source (`html`, `rich-text`, `text`, `children`, `node`, `query`), is **content**.
- Any other attribute is **style**: it changes how the block looks or works, not what it says.

Both filters below change this. They are read each time the window opens.

## Groups and inner blocks

A block that holds other blocks restores as a whole: **Replace current block**, **Replace current version** and **Restore it here** bring back the block and everything inside it as one change, so one Ctrl+Z undoes all of it. The card says how many inner blocks it holds.

When the block exists now and its inner blocks differ, the card has an expandable line such as "Inside: 1 added, 1 removed, 2 changed". Inner blocks that are identical drop out first. Of the rest, blocks of the same type pair up in order and count as changed, blocks only in the revision count as added, and blocks only in the post count as removed (a block counts with everything inside it). Open the line to see each difference. **Restore this Paragraph** (the block's own name) restores one inner block: it replaces its counterpart, or, for an added block, puts it into the group that holds it. The rest of the group stays as it is.

Template parts are not compared, because their blocks belong to the part's own document.

## Command palette

On WordPress 6.3 and later the command palette (Ctrl+K, ⌘K) has five entries, in the post editor and the Site Editor:

| Command | Does |
| --- | --- |
| Restore blocks from a revision | Opens the window for the whole post, template, part or pattern |
| Restore selected block from a revision | Opens it for the selected block. Only listed while one block is selected |
| Show history of selected block | Opens the window on **Block history** for the selected block. Only listed while one block is selected |
| Find text in old revisions | Opens the window with the search box focused |
| Show removed blocks | Opens the window on the **Removed blocks** view |

Without `wp-commands` the script still loads and the menu entries work.

## Removed blocks

The window has up to four views, as tabs: **By revision** (the list above), **Block history** (with a block selected), **Removed blocks** and **Another post**. **Removed blocks** answers "what did we lose recently". It looks through the newest 20 revisions (`axleBlockRestore.removedRevisions`) and lists every block, top level or nested, that was in one of them and is not in the post now, newest removal first.

A block counts as removed when no block now has the same markup, no block of the same type now has at least 60% of its words in common (`axleBlockRestore.removedSimilarity`; that is an edit), and it holds no block that is still in the post. Then:

- A block that was gone for several revisions, or was edited before it went, is listed once, as its newest version, with "Also in 2 older revisions".
- A block inside a removed block is not listed on its own: restoring the outer block brings it back.
- A block of the same type that now sits at its old place is labelled **Rewritten since** instead of **Removed**.
- Empty paragraphs, headings and lists are left out.

Each card shows the block type, an excerpt, who saved the last revision that had it and when, and **Preview**. The actions:

| Action | Puts the block |
| --- | --- |
| **Put it back where it was** | After the nearest earlier neighbour that is still in the post, else before the nearest later one, else at its old index limited to the list. A nested block goes back into the counterpart of its old parent (same type at the same path, else the most similar block of that type), and to the top level when that parent is gone |
| **Insert below the selected block** | Below the block that is selected in the editor. Only shown while a block of what you are editing is selected |
| **Insert at the end** | At the end of the post, template or template part |

Each is one editor change: one Ctrl+Z undoes it. The view says when it is loading, when the revisions could not load (with **Try again**), and when nothing was removed. It works in the post editor and in the Site Editor.

## Removed since the last save

In the post editor, the plugin keeps track of blocks with text that are gone since the last save. The last save is the post as it was when the editor opened, or after the last save someone clicked: the editor's own copy of the saved post, so this works without revisions too. An autosave does not move it (a draft's autosave writes the post itself). A block counts when the Removed blocks matching finds nothing like it left in the post, and it has at least five words (`axleBlockRestore.sinceSaveMinWords`; text in scripts without spaces counts two characters as a word) or an anchor. Blocks inside a removed block are counted with it. The work runs a moment after you stop changing blocks, and only while the post has unsaved changes.

| Where | Shows |
| --- | --- |
| Document sidebar, Summary panel | "You removed 3 blocks with text since the last save." with **Show them**, which opens **Removed blocks**. Below it, **Restore blocks from a revision** opens the window, whatever was removed (WordPress 7.2 moved the editor menu item to Options > Panels) |
| **Removed blocks**, at the top | **Removed since the last save**, then **Removed by your last save**: the blocks the last save left out that are not back yet. Each has **Put it back where it was** (placed against the save it was in), **Insert below the selected block** and **Insert at the end**. The revision list below leaves them out |
| A notice after a save | "Your last save removed 3 blocks with text. Put them back?" with **Show removed blocks**. Only when that save removed three or more such blocks, 100 words or more, or a block with an anchor (`axleBlockRestore.removedOnSaveNotice`). The next save takes it away |

Nothing is put back or saved without a click. `axleBlockRestore.sinceSaveEnabled` turns all of it off; `axleBlockRestore.sidebarEntry` hides the sidebar line. The Site Editor saves many things at once, so it does not track this.

The whole-post view, Removed blocks and the inserts work on the post's own blocks also when the editor shows the template around them: those blocks are inside Post Content.

## Copying a block from another post

**Another post** searches the posts and pages you can edit, by title or text, and leaves out the post you are editing. Pick one, choose **Current version** or one of its revisions, optionally filter its blocks by text, then **Insert below the selected block** or **Insert at the end** on any block, nested ones included. The block is copied, so the other post does not change. It is one editor change, like every restore.

Only posts you can edit are offered, and the server checks it, not just the screen. The search is `GET /axle-block-restore/v1/posts?search=&post_type=&exclude_id=&per_page=`. It asks `current_user_can( 'edit_post' )` for every post it finds and returns titles, types, status and dates only, never content, so it does not list titles of other people's published posts or drafts that you cannot edit (core's own search does list published ones). Reading a post's revisions or its content then goes through core's endpoints, which check `edit_post` again.

`axle_block_restore_copy_post_types` limits the post types, and an empty list turns the view off for everyone: the route then answers 403.

## Block history

Select a block, open its menu and choose **Block history** (or run **Show history of selected block** in the command palette). The window opens on the **Block history** tab: every version the block had in the revisions, newest first. An entry is one change:

| Entry | Means |
| --- | --- |
| Edited | The text, the settings or the blocks inside changed in that save. The words that changed are shown, the settings that changed are named, and for a group the entry counts the blocks added, removed and changed inside |
| Added | The block first appears in that save |
| Removed | The block is gone from that save on. The entry shows what it said last |
| Added back | The block came back after being removed |
| Oldest version found | The oldest revision looked through already had the block |
| Not saved yet | Marks an entry for what is in the editor now, when it differs from the newest save. It can be previewed, not restored |

Each entry says who saved the revision and when (relative, with the exact time on hover), tags autosaves, and counts later saves that kept the same version. **Preview** shows the block as it was. **Replace current block**, **Restore content only**, **Restore styling only** (under **More ways to restore**) and **Insert below as a copy** are the same restores as in the other views. **Copy block** puts the block's markup on the clipboard, so you can paste it into any post.

Blocks have no permanent ID, so the history follows the block from the newest revision to the oldest: in each revision it takes the identical block of the same type (the nearest one when there are copies), else the most alike block of that type. That needs at least half of its words in common, or a fifth of them when the block is the same type at the same place (`axleBlockRestore.historySimilarity`). A block with no text only matches at the same place. A block that only moved has no entry for the move. A paragraph that was split follows its first half in the first half's history and the second half in the second's, each back to the original. When there are copies of a block, an edited block at the same place wins over an untouched identical copy elsewhere.

Revisions load 50 at a time and the timeline grows as each page arrives, with a spinner and a count of the revisions looked through. It stops at 200 revisions (`axleBlockRestore.historyRevisions`) and offers **Look further back**. Entries show 20 at a time.

## Opening a block's history from a link

Other Axle plugins link here: Activity Log, Wayback and the alert emails name a change, and this address opens the window on it. The address is a public contract, so its parameters do not change.

```
/wp-admin/post.php?post=12&action=edit&axle-block-restore=history&revision=345&path=2
```

| Parameter | Value | Means |
| --- | --- | --- |
| `post` | post ID | The post to open in the editor. Required, as for any edit link |
| `action` | `edit` | Required, as for any edit link |
| `axle-block-restore` | `history` | Turns the link on. Any other value does nothing |
| `revision` | revision ID, optional | The revision to open on. WordPress 7.0 and later read `revision` in an edit address themselves and open their own revisions view, so on the way in the server renames it to `axle-revision` (a redirect, before the editor loads). Links may use either name; `axle-revision` skips the redirect. What follows applies to both: With a block, the entry for the save that kept that version is brought into view and marked **From your link**. Without a block, the **By revision** view opens with that revision selected |
| `path` | block position, optional | Numbers separated by commas, counting real blocks from 0: `2` is the third top-level block, `2,0` the first block inside it. With `revision`, it is the position **in that revision**, and the block is found again in the post as it is now with the same matching as the history. Without `revision`, it is the position in the post now |
| `anchor` | HTML anchor, optional | The block whose `anchor` attribute has this value, in the post now |
| `clientId` | block client ID, optional | The block with this client ID in the open editor. It only lasts for one editor session, so it is for scripts, not for saved links |

The block is looked up by `clientId`, then `anchor`, then `path`. The window opens on **Block history** for that block, and the block is selected in the editor. If the post has changed so much that the block is not in it any more, or no block is named, the window opens on **By revision** with the revision selected, and says so. A revision that is not in the post is said so too. Values that are not valid (a negative number, text in `path`) are dropped, and the window still opens.

The window opens once the editor has its blocks. The editor drops the parameters from the address bar when it starts, so reloading does not open the window again. Only the post editor reads the link. It needs the same permission as the window: for someone who cannot restore in that post type, nothing happens. Turn it off with the `axleBlockRestore.deepLinkEnabled` filter.

Build a link in PHP:

```php
$url = add_query_arg(
	array(
		'post'               => $post_id,
		'action'             => 'edit',
		'axle-block-restore' => 'history',
		'axle-revision'      => $revision_id,
		'path'               => implode( ',', $path ),
	),
	admin_url( 'post.php' )
);
```

## Unsaved work of other people

WordPress keeps one autosave per person per post, and only that person is told about it. If a colleague's browser died halfway through an edit, the text is in the database and nobody else can see it. In the post editor, the **By revision** list starts with **Unsaved work from other people**: one row for each person who left an autosave on this post, with their name, how long ago, and **Unsaved** next to the number of differences. Pick a row to see its blocks, matched to the post as it is now with the same matching as the saved revisions. Every restore works: **Replace current block**, **Insert below as a copy**, **Put it back**, the other ways to restore, and one block from inside a group. Nothing is saved until you update the post, and Ctrl+Z takes it back.

An autosave is replaced the next time its author edits, so the window says so, and shows its age. An autosave older than the post's last save is left out, as WordPress itself does: somebody saved the post after it, so it is not unsaved work any more (`axle_block_restore_autosaves_include_older` lists those too). The list asks the database for autosaves by name, one row per person, not for every revision. It is not history, so **Block history** and **Removed blocks** leave it out. Your own autosave stays among the saved revisions, tagged **Autosave**.

Who sees it: a person who may edit this post and other people's posts of its type (`edit_post` for the post, and the post type's `edit_others_posts`, changed with `axle_block_restore_autosaves_capability`). Everyone else gets no name, no text and no count from this plugin's window, route and WP-CLI (core's own revision routes are left as core has them):

- The list route answers 403 with the answer it gives for a post that does not exist.
- WP-CLI lists and restores from other people's autosaves only for people who may see them. WP-CLI runs as the shell, which sees them all.
- The abilities never list or read other people's autosaves, whoever asks. They read saved revisions and the person's own autosave.

## Insert below as a copy

**Insert below as a copy** sits next to the restore button everywhere an old version of a block can be restored: the versions of one block, the blocks of a revision (below the block now at that place), one block inside a group that differs from the old one, and the block history. The copy has new client IDs, and an `anchor` (or any attribute saved as the markup's `id`) that another block in the post already uses gets `-copy` added, then `-copy-2`. When a version replaces a block, that block's own anchors count as free. `axleBlockRestore.uniqueAnchors` turns this off.

A copy also loses its link to a Note (`metadata.noteId`), on the block and on every block inside it, because it would otherwise point at the original's thread. WordPress's own Duplicate keeps the link. A version that replaces a block keeps the Note thread of the block it replaces.

After a restore the editor shows a notice with **Undo**. Undo takes back that restore only, whatever you did after it: it removes the copy, or puts the replaced block back as it was. Once the restored block is edited or gone, the notice goes away, because its Undo would then take back your edit too; Ctrl+Z still works as usual. After a copy the notice also has **Compare**, which selects the new block and scrolls to it. A snackbar can hold one action only, so a copy gets the editor's own notice and the other restores keep the snackbar with **Undo**. One restore notice shows at a time.

## Locked templates

WordPress refuses a new block where a template is locked (`templateLock` `all`, `insert` or `contentOnly`, on a post type or on a block such as a Group) or where a block only allows some blocks inside it. **Replace current block**, **Insert below as a copy**, **Restore it here** and the other ways that put a block in are refused there: the window stays open and says that nothing changed. **Restore content only** and **Restore styling only** change the block where it is, which a lock allows, so they work in locked places.

## WP-CLI

The commands run as the shell user and take paths as numbers separated by commas (`2` is the third top-level block, `2,0` the first block inside it). Lists take `--format=table|json|csv|yaml|count`. Besides the editor, `restore` is the only way the plugin puts a block back: no ability changes a post.

Restoring only the content or only the styling is an editor feature: the saved markup of a block (its classes and inline styles) only comes from the block's own `save()` function, which runs in JavaScript.

| Command | Does |
| --- | --- |
| `wp axle-block-restore revisions <post> [--limit=20]` | Revisions of a post, newest first, with who saved each |
| `wp axle-block-restore autosaves <post>` | Autosaves other people left on a post, newest first, with the ID to pass to `restore` as the revision |
| `wp axle-block-restore find-deleted <post> [--revisions=20]` | Blocks in old revisions that are not in the post |
| `wp axle-block-restore find-text <post> <text> [--revisions=20]` | Blocks in old revisions that contain the text, and whether each is still in the post |
| `wp axle-block-restore history <post> <path> [--revisions=100]` | Every version of the block at `path` in the post as it is now |
| `wp axle-block-restore restore <post> <revision> <path> [--mode=insert\|replace] [--position=<n>] [--target-path=<path>] [--force]` | Puts one block from a revision back. Saves the post, so it can be undone |
| `wp axle-block-restore unsaved [--limit=20]` | Posts with an autosave newer than the last save. Without `--user` it sees every autosave |
| `wp axle-block-restore anchors <post> [--anchor=<anchor>]` | Pages that link to anchors of a post |
| `wp axle-block-restore anchors-index` | Builds the index of anchor links for every post, in batches |
| `wp axle-block-restore remind [--dry-run]` | Sends the unsaved work reminders now, or lists who would get one |
| `wp axle-block-restore dead-anchors [--rescan] [--limit=200]` | Links whose `#anchor` is gone from the page they point at. `--rescan` checks every link now |

Without `--user`, `restore` saves the rest of the post as it is, embeds and scripts included: WP-CLI turns WordPress's HTML filter (kses) off when no user is given. With `--user`, that person's rights apply, as in the editor: for someone without `unfiltered_html`, WordPress filters the whole post, not only the restored block.

## Footnotes

A footnote in a paragraph is only a marker (`<sup data-fn="...">`). The text of the note lives in the post's `footnotes` meta, as JSON. When a block with footnotes is restored, inserted as a copy or copied from another post, the editor reads the notes from the revision it came from (`GET /axle-block-restore/v1/footnotes/<post>?revision=<id>&ids[]=...`) and adds the ones the post does not have. A note the post already has is never changed. It is one more edit in the editor, saved when the post is updated, and a snackbar says how many notes came back. `wp axle-block-restore restore` does the same on the server. Restoring only the styling of a block brings no content, so no notes. Off for post types that have no footnotes meta, which WordPress registers for post types with the editor, custom fields and revisions.

## Unsaved work, site-wide

WordPress keeps an autosave for each person who edits a post, and shows it only when that post is opened. The **Unsaved work** widget on the Dashboard, `GET /axle-block-restore/v1/unsaved`, `wp axle-block-restore unsaved` and the `list-unsaved-work` ability list posts that have an autosave newer than the post's last save, newest first, with who and how long ago. The link opens the post with the restore window on that autosave.

A person always sees their own unsaved work on posts they can edit. Other people's autosaves need the same capability the restore window asks for (`axle_block_restore_autosaves_capability`). Everyone else gets no name, no title and no count. Only autosaves from the last 30 days are read (`axle_block_restore_unsaved_days`), 200 at a time (`axle_block_restore_unsaved_scan`). The list is read once a minute at most, and saving or trashing a post clears it (`axle_block_restore_unsaved_cache_seconds`, zero turns it off). The ability returns the person's own work only, as the other abilities leave other people's autosaves out.

## Unsaved work reminder

WordPress shows an autosave only when the post is opened again, so a laptop that died on Tuesday leaves work nobody asks about. A daily WP-Cron run (`axle_block_restore_remind_unsaved`) reads autosaves that are newer than their post's last save and at least 24 hours old (`axle_block_restore_reminder_after_hours`), up to 7 days back (`axle_block_restore_reminder_days`), at most 500 per run. Each person who opted in gets one plain text email listing their own posts, up to 10 (`axle_block_restore_reminder_max_posts`), each with the link that opens the restore window on that autosave.

Nobody gets mail until they tick **Email me when I leave unsaved work on a post** under **Unsaved work** on their profile. A site that wants it on for everybody returns true from `axle_block_restore_reminder_default`; a person's own choice, yes or no, always wins. `axle_block_restore_reminders_enabled` turns the whole thing off, and the checkbox with it.

The recipient's own rights decide what is listed: the post type's capability and `edit_post` for each post, checked for that person, not for whoever runs the job. An autosave is mailed once. A note per post (the autosave's write time) is kept in the person's user meta, and the post is mailed about again only after the autosave is written to again and is old enough again. `wp axle-block-restore remind` runs it now, and `--dry-run` lists who would get mail and for which posts without sending or remembering anything.

The choice and the notes are personal data. They are in the personal data export and erased by the eraser, and the privacy policy guide has a suggested text. Deleting the plugin removes them.

## Anchor guard

Removing or renaming a block's anchor leaves every link that ends in `#pricing` jumping to the top of the page. In the post editor the plugin remembers the anchors the post had when it loaded or was last saved. When one is gone and other pages link to it, a notice names those pages (up to five) and offers **Put the anchor back** when the block is still there, or **Show removed blocks** when it is not. While the first index is still running, or when the request fails, the notice says the check may have missed pages, so an empty answer is never passed off as "nobody links here". The notice goes when the anchor is back, and after a save.

The pages come from an index, not a scan: when a post is saved, each link in it that ends in an anchor and points at a page of this site is stored as a meta row on that post, `_axle_block_restore_anchor_link`, with the value `<target post ID>#<anchor>`. A link with no address (`#team`) points at the post itself. Menu links count too: a Navigation Link or Submenu block keeps its address in the block comment, not in an `<a>`, and the index reads it from there. The first index of an existing site is built in the background by WP-Cron, 50 posts at a time, or at once with `wp axle-block-restore anchors-index`. When a post type is added later, the index counts as incomplete again and runs once more, so its posts are covered. `GET /axle-block-restore/v1/anchors/<post>?anchors[]=pricing` answers from it. It needs `edit_post` on the post, and lists only pages the person may read.

## Dead anchors

The anchor guard works while you edit. The dead anchor check works afterwards: a menu or a page links to `/pricing/#plans`, the heading was renamed months ago, and the link now opens the page at the top. Nobody sees it.

Once the index of links is complete, a pass reads it in batches of 100 rows by WP-Cron, at most once a day (`axle_block_restore_dead_anchors_interval`), starting when an admin screen loads. For each link it asks which anchors the target page has now: every `id` and `name` in its stored markup, and every block `anchor` attribute. A link whose anchor is not among them is dead. Anchors are case sensitive, as in a browser. The result is saved in one option, up to 200 links, with the total.

Left out on purpose: `top`, `comments`, `respond`, `content`, `main`, `primary`, anything that starts with `comment-` or `:~:` (the browser or the theme makes those), links whose target page is gone or in the Trash, and links on pages in the Trash. Some themes add ids to headings when the page is shown, so they are not in the stored content; add them with `axle_block_restore_dead_anchors_target_anchors`, or hide the fragment with `axle_block_restore_dead_anchors_ignore`.

`wp axle-block-restore dead-anchors` lists the last result, and `--rescan` checks every link now. The Site Health test and the `list-dead-anchors` ability list only links on pages the person may edit that point at pages they may read. `axle_block_restore_dead_anchors_enabled` turns the whole check off. Nothing is changed on any page: the list is for you to fix.

## Site Health

Tools > Site Health has a test, **Revisions for Axle Block Restore**. It is recommended when a post type that has the plugin keeps no revisions (named by its label, such as Patterns) (`WP_POST_REVISIONS` set to 0 or false, or a `wp_revisions_to_keep` filter), because there is then nothing to restore from.

A second test, **Anchor links for Axle Block Restore**, is recommended while the first index of anchor links is not complete, which happens when WP-Cron does not run.

A third test, **Links to anchors for Axle Block Restore**, is recommended when a link on the site points at an anchor its page no longer has. It names up to ten of them, with a link to edit the page that holds each.

## The states of the window

Each revision and block carries a tone and a word. The tones are core's `Badge` intents.

| Label | Tone | Means |
| --- | --- | --- |
| Not in the post now | error | The block is in the revision and not in the post |
| Changed since | warning | The same block is in the post now with other content |
| Same as now | good | An identical block exists now |
| Best match | info | The closest version of the selected block |
| Found by your search | info | The block you picked in the search results |
| Added, Removed, Changed | good, error, warning | Inside a group, what restoring the whole group would do |
| Removed | error | In the Removed blocks view: in a recent revision, not in the post now |
| Rewritten since | warning | In the Removed blocks view: a block of the same type is at its old place now |
| Edited, Added, Added back | info, good, good | In Block history: what happened to the block in that save |
| Removed | error | In Block history: the block is gone from that save on |
| Oldest version found | neutral | In Block history: the oldest revision looked through has the block |
| Not saved yet | warning | In Block history: what is in the editor now, not in a revision |
| Unsaved | neutral | In the revision list: an autosave somebody else left, not yet a saved revision |
| From your link | info | In Block history: the version a history link named |

Loading shows a spinner with "Loading revisions…", and in Block history with the number of revisions looked through. The results are announced to screen readers. A revision list that cannot load shows an error with **Try again**. A post without revisions, and a template that still comes from the theme, show a note that says why the list is empty.

## Hooks

PHP:

| Hook | Type | Use |
| --- | --- | --- |
| `axle_block_restore_post_types` | filter | `( string[] $post_types )`. Post types that get Axle Block Restore in the post editor and the abilities. Default every REST-enabled post type with revisions and the editor. Types without revisions are dropped |
| `axle_block_restore_site_editor_post_types` | filter | `( string[] $post_types )`. Post types that get it in the Site Editor. Default `wp_template`, `wp_template_part` and `wp_block`. Types that do not exist, have no revisions or are not in the REST API are dropped |
| `axle_block_restore_capability` | filter | `( string $capability, string $post_type )`. Capability a user needs before the scripts load for a post type. Default the type's own `edit_posts` capability: `edit_theme_options` for templates and parts, `edit_posts` for patterns and posts. An empty value falls back to the default |
| `axle_block_restore_copy_post_types` | filter | `( string[] $post_types )`. Post types the **Another post** view copies from, and the search route allows. Default every post type the user can edit that has Axle Block Restore. Types the user cannot edit are dropped. An empty array turns the view off and makes the route answer 403 |
| `axle_block_restore_copy_max_results` | filter | `( int $max )`. Most posts one search returns. Default 20 |
| `axle_block_restore_history_max_revisions` | filter | `( int $max )`. Most revisions the `block-history` ability and the `history` command look through. Default 200 |
| `axle_block_restore_history_similarity` | filter | `( array $settings, int $post_id )`. `similarity` (default 0.5) and `position_similarity` (default 0.2), the shares of words two versions need in common, as in the editor |
| `axle_block_restore_autosaves_capability` | filter | `( string $capability, string $post_type )`. Capability, besides `edit_post`, needed to see and restore from other people's autosaves. Default the post type's `edit_others_posts` |
| `axle_block_restore_autosaves_limit` | filter | `( int $limit, int $post_id )`. Most autosaves of other people in the list. Default 20 |
| `axle_block_restore_autosaves_include_older` | filter | `( bool $include, int $post_id )`. Whether autosaves older than the post's last save are listed too. Default false |
| `axle_block_restore_autosaves` | filter | `( array $items, int $post_id )`. The list the editor shows, after the capability check. Each item has `id`, `author_id`, `author`, `date_gmt` and `content` |
| `axle_block_restore_autosaves_listed` | action | `( int $post_id, array $items )`. Autosaves of other people were listed for the current person |
| `axle_block_restore_history_read` | action | `( int $post_id, int[] $path, array $history )`. The history of a block was read through the ability or WP-CLI |
| `axle_block_restore_footnotes_enabled` | filter | `( bool $enabled, string $post_type )`. Whether restoring a block brings back its footnotes. Default true when WordPress registered the `footnotes` meta for the post type |
| `axle_block_restore_footnotes` | filter | `( array $notes, string[] $ids, int $post_id, int $revision_id )`. The footnotes (`id`, `content`) read from the revision for a restored block, before they are merged into the post |
| `axle_block_restore_footnotes_restored` | action | `( int $post_id, array $added, int $revision_id )`. After `wp axle-block-restore restore` saved footnotes into a post. The editor fires `axleBlockRestore.footnotesRestored` instead |
| `axle_block_restore_unsaved_widget` | filter | `( bool $show )`. Whether the Dashboard has the Unsaved work widget. Default true for people who can edit posts |
| `axle_block_restore_unsaved_limit` | filter | `( int $limit )`. Most posts the unsaved work list shows. Default 20 |
| `axle_block_restore_unsaved_days` | filter | `( int $days )`. How many days back an autosave counts as unsaved work. Default 30 |
| `axle_block_restore_unsaved_scan` | filter | `( int $scan )`. How many autosaves one lookup reads before it checks who may see them. Default 200 |
| `axle_block_restore_unsaved_cache_seconds` | filter | `( int $seconds )`. How long the list of autosaves is kept before it is read again. Zero turns the cache off. Default 60 |
| `axle_block_restore_unsaved_empty_message` | filter | `( string $message )`. The line the widget shows when nothing is waiting |
| `axle_block_restore_unsaved` | filter | `( array $items, bool $own_only )`. The list, after the permission checks. Each item: `post_id`, `title`, `post_type`, `autosave_id`, `author_id`, `author`, `own`, `date_gmt`, `link` |
| `axle_block_restore_unsaved_listed` | action | `( array $items, bool $own_only )`. After the list was read for the current person |
| `axle_block_restore_anchor_guard_enabled` | filter | `( bool $enabled, string $post_type )`. Whether the anchor guard works for a post type: the link index and the warning. Default true for every post type that has Axle Block Restore |
| `axle_block_restore_anchor_max_links` | filter | `( int $max )`. Most anchor links indexed for one post. Default 200 |
| `axle_block_restore_anchor_scan` | filter | `( int $max )`. Most pages read for one question about anchors. Default 200 |
| `axle_block_restore_anchor_links_limit` | filter | `( int $max )`. Most pages listed for one anchor. Default 20 |
| `axle_block_restore_anchor_batch` | filter | `( int $size )`. Posts per indexing batch. Default 50 |
| `axle_block_restore_reminders_enabled` | filter | `( bool $enabled )`. Whether the daily unsaved work reminder runs, and the profile checkbox shows. Default true |
| `axle_block_restore_reminder_default` | filter | `( bool $default, int $user_id )`. Whether people who never chose get the reminder. Default false |
| `axle_block_restore_reminder_after_hours` | filter | `( int $hours )`. How old an autosave must be to count as forgotten. Default 24, at least 1 |
| `axle_block_restore_reminder_days` | filter | `( int $days )`. How far back a forgotten autosave is still mailed about. Default 7 |
| `axle_block_restore_reminder_scan` | filter | `( int $scan )`. Autosaves one read of the daily run takes, one batch after another until none are left. Default 500 |
| `axle_block_restore_reminder_max_posts` | filter | `( int $max )`. Posts one reminder lists. Default 10 |
| `axle_block_restore_reminder_items` | filter | `( array $items, WP_User $user )`. The posts one person is reminded about, after their own rights were checked. Each: `post_id`, `title`, `autosave_id`, `date_gmt`, `link` |
| `axle_block_restore_reminder_mail` | filter | `( array $mail, WP_User $user, array $items )`. `to`, `subject` and `message` before sending. An empty `to` skips the person |
| `axle_block_restore_reminder_sent` | action | `( int $user_id, array $items )`. After a reminder was sent |
| `axle_block_restore_dead_anchors_enabled` | filter | `( bool $enabled )`. Whether the site is checked for links to anchors that are gone. Default true |
| `axle_block_restore_dead_anchors_ignore` | filter | `( string[] $fragments )`. Fragments the check never reports. Default `top`, `comments`, `respond`, `content`, `main`, `primary` |
| `axle_block_restore_dead_anchors_target_anchors` | filter | `( string[] $anchors, int $post_id )`. Anchors a page has, for the check. Add the ones a theme makes when the page is shown |
| `axle_block_restore_dead_anchors_batch` | filter | `( int $size )`. Index rows per batch of the check. Default 100 |
| `axle_block_restore_dead_anchors_max` | filter | `( int $max )`. Most dead links kept. The total is still counted. Default 200 |
| `axle_block_restore_dead_anchors_interval` | filter | `( int $seconds )`. Time between two checks. Default one day, at least one hour |
| `axle_block_restore_dead_anchors` | filter | `( array $items )`. Dead links listed for the current person, after the permission checks. Each: `post_id`, `title`, `edit`, `link`, `target`, `target_title`, `anchor` |
| `axle_block_restore_dead_anchors_scanned` | action | `( array $items, int $total )`. After a pass over the links finished. Each item: `post_id`, `target`, `anchor` |
| `axle_block_restore_anchor_links` | filter | `( array $found, int $post_id, array $anchors )`. Pages that link to anchors of a post, by anchor, after the permission checks. Each page: `id`, `title`, `link`, `edit`, `self` |
| `axle_block_restore_anchors_checked` | action | `( int $post_id, array $found )`. After the pages that link to a post's anchors were looked up |
| `axle_block_restore_anchors_indexed` | action | `( int $post_id, string[] $links )`. After the anchor links of a post were indexed. Each link is `<target post ID>#<anchor>` |
| `axle_block_restore_max_revisions` | filter | `( int $max )`. Most revisions the find abilities and commands look through. Default 50 |
| `axle_block_restore_restored` | action | `( int $post_id, array $block, int $revision_id, string $mode )`. A block was saved back with `wp axle-block-restore restore` |
| `axle_block_restore_works_with` | filter | `( array $pair )`. The "Works well with Activity Log with Undo" line at the bottom of the restore window: `name`, `url` and `text`, where `%s` becomes the linked name. It is hidden once that plugin is active. Return an empty array to hide it always |

JavaScript, through `wp.hooks`:

| Hook | Type | Use |
| --- | --- | --- |
| `axleBlockRestore.canRestore` | filter | `( boolean canRestore, Object block )`. Whether a block's menu and the "Restore selected block" command are offered for a block |
| `axleBlockRestore.revisionsPerPage` | filter | `( number perPage )`. Revisions loaded at a time, 1 to 100. Default 50 |
| `axleBlockRestore.removedRevisions` | filter | `( number count )`. How many of the newest revisions the Removed blocks view looks through, 1 to 100. Default 20 |
| `axleBlockRestore.removedSimilarity` | filter | `( number similarity )`. Share of words, 0 to 1, a block of the same type now must have in common with an old block for it to count as edited, not removed. Default 0.6. 1 lists every block that is not identical |
| `axleBlockRestore.removedBlocks` | filter | `( Object[] entries, { revisionIds } )`. The blocks listed as removed, newest removal first. Each has `name`, `title`, `text`, `path`, `block`, `revisionId`, `revisionIds` and `rewritten` |
| `axleBlockRestore.historyRevisions` | filter | `( number count )`. How many revisions Block history looks through before it offers **Look further back**, 1 to 1000. Default 200 |
| `axleBlockRestore.historySimilarity` | filter | `( { similarity, positionSimilarity } settings )`. Share of words, 0 to 1, two versions need in common for the history to follow the block, and for the whole-post view to pair a revision's block with the block now: `similarity` (default 0.5), and `positionSimilarity` for the same type at the same place (default 0.2) |
| `axleBlockRestore.historyEntries` | filter | `( Object[] entries, { clientId, revisionIds } )`. The entries of a block's history, newest first. Each has `type` (`first`, `added`, `edited`, `removed`, `readded`), `revisionId` (`current` for what is not saved), `revisionIds`, `when`, `author`, `autosave`, `item` (the version, or null for removed), `previous` and `change` |
| `axleBlockRestore.uniqueAnchors` | filter | `( boolean unique, Object block )`. Whether a block put into the post gets anchors that no other block uses. Default true |
| `axleBlockRestore.windowTitle` | filter | `( string title, string view, Object\|null target )`. The window's title. By default it names the open tab: "History of this Paragraph", "Removed blocks", "Copy from another post" |
| `axleBlockRestore.deepLinkEnabled` | filter | `( boolean enabled, { revision, path, anchor, clientId } link )`. Whether a history link opens the window. Default true |
| `axleBlockRestore.deepLinkOpened` | action | `( { clientId, revision, missing } )`. A history link opened the window. `clientId` is the block it was matched to now, or null. `missing` is true when the link named a block that is not in the post any more |
| `axleBlockRestore.restoredMessage` | filter | `( string message, string mode )`. The message of the notice after a restore or insert |
| `axleBlockRestore.sinceSaveEnabled` | filter | `( boolean enabled )`. Whether the post editor tracks blocks with text removed since the last save: the sidebar line, the list at the top of Removed blocks and the notice after a save. Default true |
| `axleBlockRestore.sinceSaveMinWords` | filter | `( number words )`. Words a removed block needs to count. A block with an anchor always counts. Default 5 |
| `axleBlockRestore.sinceSaveBlocks` | filter | `( Object[] entries, { postId } )`. The blocks counted as removed since the last save. Each has `name`, `title`, `text`, `path` (in the last save), `block` and `rewritten` |
| `axleBlockRestore.removedOnSaveNotice` | filter | `( boolean show, Object[] entries )`. Whether a save that removed blocks with text shows the notice. Default true for three or more blocks, 100 words or more, or a block with an anchor |
| `axleBlockRestore.removedOnSaveMessage` | filter | `( string message, Object[] entries )`. The text of that notice |
| `axleBlockRestore.removedOnSave` | action | `( { entries, postId } )`. A save removed blocks with text and the notice offered them back |
| `axleBlockRestore.sidebarEntry` | filter | `( boolean show )`. Whether the document sidebar's Summary panel has the plugin's line. Default true |
| `axleBlockRestore.refusedMessage` | filter | `( string message, string mode )`. The message the window shows when the editor refuses a restore (a locked template, or a place that only takes some blocks) |
| `axleBlockRestore.copyPostTypes` | filter | `( string[] postTypes )`. Post types the Another post view offers. Can only narrow the PHP list. An empty array hides the view |
| `axleBlockRestore.attributeRole` | filter | `( string role, string name, string blockName, Object schema )`. Whether an attribute is `content`, `style` or `keep` for a partial restore. Default from `block.json` `role`, the attribute's source and the style list. Any other return value is ignored |
| `axleBlockRestore.styleAttributes` | filter | `( string[] names, string blockName )`. Attribute names that count as style. Default `style`, `className`, `align`, `layout`, `backgroundColor`, `textColor`, `fontSize`, `fontFamily`, `gradient`, `borderColor` |
| `axleBlockRestore.restoreModes` | filter | `( string[] modes )`. Ways to restore one block: `replace`, `content`, `style`. Default all three. `replace` is always kept, unknown names are dropped |
| `axleBlockRestore.commands` | filter | `( Object[] commands, string\|null blockId )`. Command palette entries, each `{ name, label, icon, callback }`. Add, change or remove entries |
| `axleBlockRestore.opened` | action | `( { clientId, postType, postId, focusSearch, view } )`. The window opened. `view` is `revisions`, `history`, `removed` or `other`. `clientId` is null for the whole post, template, part or pattern. Template and part IDs look like `theme//slug` |
| `axleBlockRestore.restored` | action | `( { mode, block, revisionId, postId, postType } )`. A block came back. `mode` is `replace`, `content`, `style`, `insert-after`, `replace-at`, `insert-at`, `insert-below`, `inner-replace`, `inner-insert`, `inner-insert-below`, `removed-place`, `removed-end`, `removed-below`, `other-post-below` or `other-post-end`. A block removed since the last save comes back as `removed-place`, `removed-end` or `removed-below` with `revisionId` `last-save`. For the last two the details also have `sourcePostId` and `sourcePostType`, and `revisionId` is a revision of that post or `current` |
| `axleBlockRestore.footnotesEnabled` | filter | `( boolean enabled, Object block )`. Whether restoring a block brings back its footnotes. Default true |
| `axleBlockRestore.footnotesMessage` | filter | `( string message, Object[] notes )`. The notice after footnotes came back |
| `axleBlockRestore.footnotesRestored` | action | `( { notes, block, revisionId } )`. After the footnotes of a restored block were added to the post |
| `axleBlockRestore.anchorGuardEnabled` | filter | `( boolean enabled )`. Whether the editor warns about removed or renamed anchors that other pages link to. Default true |
| `axleBlockRestore.anchorGuardMessage` | filter | `( string message, Object lost, Object[] pages )`. The warning. `lost` has `anchor`, `kind` (`renamed` or `removed`), `clientId` and `newAnchor` |
| `axleBlockRestore.anchorGuardUnsureMessage` | filter | `( string message, Object lost )`. The notice shown when an anchor is gone and the check cannot say who links to it, because the index is not finished or the request failed |
| `axleBlockRestore.anchorLinksFound` | action | `( { anchor, pages, postId } )`. After the editor warned about an anchor |
| `axleBlockRestore.anchorLinksUnknown` | action | `( { anchor, postId } )`. After the editor said it cannot tell who links to an anchor |

```js
// No restoring for reusable blocks, and log every restore.
wp.hooks.addFilter( 'axleBlockRestore.canRestore', 'my-plugin', ( canRestore, block ) => canRestore && 'core/block' !== block.name );
wp.hooks.addAction( 'axleBlockRestore.restored', 'my-plugin', ( details ) => console.log( 'Restored', details.block.name, 'from revision', details.revisionId ) );

// Treat a custom block's "heading" attribute as content, and a "variant" attribute as style.
wp.hooks.addFilter( 'axleBlockRestore.attributeRole', 'my-plugin', ( role, name, blockName ) => {
	if ( 'my/card' !== blockName ) {
		return role;
	}
	return 'heading' === name ? 'content' : 'variant' === name ? 'style' : role;
} );
```

```php
// Templates and parts only for people who can manage options, and no support for patterns in the Site Editor.
add_filter( 'axle_block_restore_site_editor_post_types', static fn( array $types ) => array_diff( $types, array( 'wp_block' ) ) );
add_filter( 'axle_block_restore_capability', static fn( string $cap, string $type ) => in_array( $type, array( 'wp_template', 'wp_template_part' ), true ) ? 'manage_options' : $cap, 10, 2 );
```

Load that script with `wp-hooks` as a dependency, on `enqueue_block_editor_assets`.

## Abilities

On WordPress 6.9 and later, Axle Block Restore registers read-only [abilities](https://developer.wordpress.org/apis/abilities/), which AI agents find and run through the [MCP adapter](https://github.com/WordPress/mcp-adapter) and anything else through the REST API under `/wp-abilities/v1/`. Each one is marked public, which the MCP adapter needs before it lists an ability, and `readonly`. None of them changes a post: a block is put back in the editor, or with `wp axle-block-restore restore`.

The Site Editor's own types (templates, template parts, synced patterns) follow `axle_block_restore_site_editor_post_types` here too: taking `wp_block` out of that list stops the abilities reading patterns, not only the Site Editor from offering them.

Abilities work with post IDs, so they reach templates, template parts and patterns by the ID of their post.

In the editor the plugin guesses which old block matches which current one. An agent does not need the guess: it finds text that was deleted or changed, with the revision and the path of the exact block. A path counts blocks from 0, one number per level: `[2]` is the third top-level block, `[2, 0]` the first block inside it.

| Ability | Does |
| --- | --- |
| `axle-block-restore/list-revisions` | Read-only. Revisions of `post_id`, newest first, with who saved each |
| `axle-block-restore/block-history` | Read-only. Every version the block at `path` (in the post as it is now) had in the newest `revisions` revisions (default 100, up to 200), newest first: type (`first`, `added`, `edited`, `removed`, `readded`), `revision_id`, `date`, `author`, `autosave`, the text and the text before, whether the text changed, the settings that changed, and how many saves kept that version. An entry with `current` true is what the post has now when it is newer than the newest revision |
| `axle-block-restore/find-deleted` | Read-only. Blocks whose text is in an old revision but not in the post, each with its `revision_id` and `path`, which `wp axle-block-restore restore` takes |
| `axle-block-restore/find-text` | Read-only. Blocks in old revisions containing `text`, and whether each is still in the post |
| `axle-block-restore/list-unsaved-work` | Read-only. Posts where the current person has an autosave newer than the last save. Their own work only, on posts they may edit |
| `axle-block-restore/list-anchor-links` | Read-only. Pages that link to anchors of `post_id`, by anchor. Needs `edit_post` on the post. Pages the person may not read are left out |
| `axle-block-restore/list-dead-anchors` | Read-only. Links that end in an anchor their page no longer has, from the last check. Needs `edit_posts`, and lists only pages the person may edit that point at pages they may read |

All four need `edit_post` on that post, in a post type that has Axle Block Restore, and the capability the editor asks for (`axle_block_restore_capability`), so narrowing that filter narrows the abilities too. A revision is only read through its parent post, and other people's autosaves are never read. The find abilities look through 20 revisions by default, 50 at most (`axle_block_restore_max_revisions`).

## REST

Revisions are fetched 50 at a time from `/wp/v2/<rest base>/<id>/revisions` with `context=edit` and `_fields=id,wp_id,author,modified,date_gmt,slug,content.raw,axle_block_restore_author`, so the server returns raw block markup and never renders the content. The rest base is `templates`, `template-parts` or `blocks` in the Site Editor.

Template and template part revisions come from core's templates controller, so each one has `id` set to the template's ID (`theme//slug`), its own ID in `wp_id`, and its time in `modified`, in the site's time zone. The window reads those.

The plugin adds five read-only routes and one read-only field to revision responses. `/axle-block-restore/v1/posts` is described under Copying a block from another post. `/axle-block-restore/v1/autosaves/<post>` lists the autosaves other people left on a post, as revision-shaped items (`id`, `author_id`, `date_gmt`, `slug`, `content.raw`, `axle_block_restore_author`), newest first. It answers 403 unless the person may edit that post and other people's posts of its type. `/axle-block-restore/v1/footnotes/<post>`, `/axle-block-restore/v1/unsaved` and `/axle-block-restore/v1/anchors/<post>` are described under Footnotes, Unsaved work and Anchor guard. The first and the last answer 403 unless the person may edit that post.

| Field | Value |
| --- | --- |
| `axle_block_restore_author` | Display name of the revision's author. Editors cannot always list users, so the name comes with the revision |

## Data

Restores are normal editor changes, saved like any other edit. The only thing the plugin stores for restoring is the index of anchor links: one `_axle_block_restore_anchor_link` meta row per link on the linking post, two options (`axle_block_restore_anchors_indexed`, `axle_block_restore_anchors_cursor`) and one WP-Cron event (`axle_block_restore_index_anchors`) while the first index is built. The dead anchor check keeps its last result in one option (`axle_block_restore_dead_anchors`, plus `axle_block_restore_dead_anchors_scan` while a pass runs) and uses the WP-Cron event `axle_block_restore_scan_dead_anchors`. The reminder keeps one user meta key for the choice (`axle_block_restore_reminders`) and one per site for the posts a person was told about (`<prefix>axle_block_restore_reminded`). Deleting the plugin removes all of it, on every site of a network. The index and the result hold post IDs and anchor names, no personal data.
