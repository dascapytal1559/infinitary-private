# show-settings opens a Knowledge section

INF-158, from INF-156's approved plan: the captain asked for knowledge as a page in Settings.
The knowledge browser moved from a stage card to a Settings section, so `show-settings` takes `knowledge` as a section.
Its `item` is `d:<direction id>` for one rule, `tab:<directions|graph|concepts|findings>` for a tab, or `entry:<id>` (`entry:<id>@<revision>` for an earlier revision) for one entry.
The words sit in the `show-settings` line, its one home, and say nothing a project must have.
The section name joins the list the line already prints, and the item sentence grows by about 40 tokens (`tests/firstmate-fixed-context.test.ts`).
