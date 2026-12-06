# Index Script

Self-generating index notes for Obsidian (DataviewJS).

A folder's index note automatically builds tables of its child indexes and notes, instead of manually maintaining lists.

## Idea

The folder structure already describes how your notes are organized. Index Script uses it as the source of truth: a folder's index shows what it owns and links to the index one level up. Move notes and folders as usual; the lists will update themselves.

The script only reads the vault and does not change anything in it.

## Configuration

The index behavior is configured by frontmatter keys in the index note itself.

## License

[MIT](LICENSE) © 2026 Denis