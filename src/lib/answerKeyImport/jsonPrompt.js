/**
 * jsonPrompt.js — the prompt a creator gives ChatGPT (or any AI chat) to turn a
 * printed answer key into JSON the Answer Key screen can read.
 *
 * WHY it insists on "transcribe, never solve": a chat AI asked for "the answer
 * key" will happily work the questions out, and a solved key looks exactly
 * like a transcribed one. Every answer here must come from the printed key.
 *
 * WHY option numbers stay as printed: we store option INDEXES (0-based), and an
 * AI that "helpfully" converts "(3)" to 2 shifts every answer by one. The
 * matcher (keyMatch.js) does the conversion; the prompt forbids it.
 *
 * WHY it asks about sets instead of picking one: there is a person in the chat.
 * A key with Set A and Set B columns has two right answers per question, and
 * only the creator knows which paper they uploaded.
 *
 * One source for the guide page and anything else that shows the prompt:
 * import it, never copy it.
 */

export const ANSWER_KEY_JSON_PROMPT = String.raw`You are helping me copy a printed ANSWER KEY into JSON. I will attach a screenshot or photo of the key, or paste its text, below this message.

Rules:
1. Transcribe only: never solve a question, and never answer from your own knowledge. Every answer must come from the key I give you.
2. One entry per printed question number. Never skip a number, never renumber, never merge two questions.
3. Write each answer exactly as printed, without the brackets around it:
   - An option NUMBER stays that number: "(3)" is 3. Never convert it to a zero-based index (3 must not become 2).
   - An option letter stays that letter: "(b)" is "b".
   - A numeric answer is a string, as printed: "(2035)" is "2035", "(0.5)" is "0.5", "(-3)" is "-3".
   - Several marked options become an array: "(1, 3)" or "(AC)" is [1, 3] or ["A", "C"].
   - A word such as Bonus or Dropped stays that word: "Bonus".
   - A dash, a blank or no answer is null.
   - A cell you cannot read is "?". Do not guess it.
4. Sections: if the key prints section headings (Physics, Chemistry, Part A…), make one entry in "sections" per heading and use the heading as "name", exactly as printed. If there are no headings, use ONE section named "All".
5. If the key has several sets or columns (Set A / Set B, Shift 1 / Shift 2, Code 1 / Code 2) and I have not told you which one to use, STOP and ask me which set before you write any JSON.
6. Keep the order of the key. The question numbers are the keys of "answers", as strings.

Output ONLY the JSON, between these two lines, with nothing else around it:
<<<ANSWER_KEY_START>>>
{
  "schema": "mocksetu-answer-key-1",
  "sections": [
    { "name": "Physics", "answers": { "1": 4, "2": "b", "3": [1, 3], "21": "34", "22": "2035", "30": null } }
  ]
}
<<<ANSWER_KEY_END>>>

The shape above is an example: use the real headings, numbers and answers from my key, and every question in it.`;

/**
 * A three-section sample (Mathematics, Physics, Chemistry · numbering 1 to 5 in
 * each) with every kind of value: option numbers, a letter, several options,
 * numeric answers, a word and a blank.
 */
export const ANSWER_KEY_SAMPLE_JSON = String.raw`{
  "schema": "mocksetu-answer-key-1",
  "sections": [
    { "name": "Mathematics", "answers": { "1": 4, "2": 1, "3": "c", "4": [1, 3], "5": "12" } },
    { "name": "Physics", "answers": { "1": 2, "2": 3, "3": "0.5", "4": "2035", "5": null } },
    { "name": "Chemistry", "answers": { "1": 1, "2": "Bonus", "3": 4, "4": "-3", "5": ["A", "D"] } }
  ]
}`;
