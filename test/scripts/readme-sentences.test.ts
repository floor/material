import { expect, test } from "bun:test";

import { readmeSentences } from "../../scripts/readme-blocks";

test("counts all five code spans in a sentence with colons inside backticks", () => {
  const text = 'Use `a` and `x: y` or `b` and `z: w` followed by `c`.';
  expect([...readmeSentences(text)]).toEqual([{ text, codeSpans: 5 }]);
});

test("keeps punctuation in code and splits at punctuation in prose", () => {
  const first = 'Use `a. b; c? d! e: f`.';
  const second = 'Then set `label: "Save"`:';
  const third = 'Read `label`.';
  expect([...readmeSentences(`${first} ${second}\n${third}`)]).toEqual([
    { text: first, codeSpans: 1 },
    { text: second, codeSpans: 1 },
    { text: third, codeSpans: 1 },
  ]);
});

test("recognizes a longer backtick delimiter around literal backticks", () => {
  const text = 'Write `` `name: value` `` and `plain`.';
  expect([...readmeSentences(text)]).toEqual([{ text, codeSpans: 2 }]);
});

test("treats an unmatched backtick as prose", () => {
  expect([...readmeSentences('One `unmatched: two.')]).toEqual([
    { text: 'One `unmatched:', codeSpans: 0 },
    { text: 'two.', codeSpans: 0 },
  ]);
});
