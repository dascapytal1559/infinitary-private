# Organization groups by owner

A project view's `organization` is the group of the owner its first repository's address names, in lower case, absent for the signed-in account's own projects and for a project with no address.
Its `id` is the host and owner, such as `github.com/acme-labs`, and its `name` is the owner, and it carries no `icon`.
`inf:projects:groups`, `inf:projects:groups:set` and `inf:projects:name-organization` are no longer served, and `inf:projects:set-icon` no longer takes a group.
`inf:projects:groups:preview` still answers what a repository's move between projects would do to who reads an organization's directions.
An older window or phone that asks for the removed requests is refused, so it shows no Groups box and offers no group icon or name; it draws the groups it is given as before.
