# Public datasets for Create

Each dataset is two files here. Before `dev` and `build`, `scripts/datasets.ts`
checks them and writes a fixed copy to `public/datasets/` (its name carries a
fingerprint of its contents) and the index `lib/hosted-datasets.ts`. Copies are
fetched only when a maker or visitor first uses one, then kept on that device,
so tools built on them work offline. "Keep every dataset on this device" on the
start screen fetches them all at once.

```
datasets/<id>.csv     the values (or <id>.tsv); column names in the first row
datasets/<id>.json    what people are told about it
```

To check without starting the app: `npm run datasets -w apps/create`.

## The description file

```json
{
  "title": "Palmer penguins: body size of three Antarctic species",
  "summary": "One sentence on what is in it.",
  "topics": ["Animals", "Ecology"],
  "keywords": ["extra", "search", "words"],
  "origin": "Who measured it, in plain words.",
  "citation": "How to cite it.",
  "licence": "CC0 1.0 (public domain)",
  "example": false,
  "limits": ["What the data cannot tell you, one sentence each."],
  "columns": {
    "body_mass_g": { "label": "Body mass", "unit": "g", "type": "number", "meaning": "Weight of the penguin." }
  },
  "teach": {
    "body_mass_g": "Why this column matters, offered by the coach when a maker first uses it."
  }
}
```

The script refuses a dataset (and writes nothing) when:

- `title`, `summary`, `origin`, `licence` or `citation` is missing;
- `example` is not `true` (made-up or simulated) or `false` (real measurements);
- there is no topic, or no limit;
- any column in the file lacks a `label` and a one-sentence `meaning`, or the
  description names a column the file does not have;
- a column is described as numbers but holds something else;
- the file has more than 100,000 rows (summarise it or cut a subset first; scatter plots over 3,000 points are drawn as a grid of counts);
- a `.csv` has no `.json`, or the id is not lower-case letters, digits and hyphens.

A column without a `teach` sentence is allowed but noted: the coach then has
nothing to say about it.

`type` can override how a column is read: `"category"` for codes or years that
look like numbers but name groups, `"text"` for IDs and names.

Changing a file gives it a new fingerprint, and devices drop their old copy.
Tools that use the dataset then see the new values, so keep a dataset's columns
stable once tools rely on it.
