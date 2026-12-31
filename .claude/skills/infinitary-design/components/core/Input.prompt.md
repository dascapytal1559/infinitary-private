Standard bordered text input for settings (hosts, names, overrides).
```jsx
<Input placeholder="user@host" mono/>
```
mono for machine addresses/ids.
A mono field whose placeholder is words rather than an example value ("From its name", not "user@host") also takes `wordHint`, which keeps the hint in the reading font. onSend is what the field sends: Enter, ⌘Enter or Ctrl+Enter call it, never an input method's Enter or a held key's repeats.
TextArea is the same look in many lines: Enter adds a line, and ⌘Enter or Ctrl+Enter call its onSend.
A panel sends from these fields, never a form: its frame fires no submit.
For the main prompt surface use VoiceInput, not Input.
For a secret's value use SecretField: a password Input that keeps the line breaks of a pasted key, which a plain password input drops.

## Selects

A select is a native `<select>` that draws the app's chevron rather than the system's arrow (`design/select.css`, which the window and every frame load).
The chevron is 8 px wide and 4 px tall, takes the words' color, dimmed when disabled, and sits `--space-3` from the end edge whatever the select's padding; the end padding grows to hold it, so words never run under it.
The words sit at the select's own start padding, as an input's do.
It moves to the left in right-to-left languages and keeps pointing down.
The list it opens stays the system's own.
