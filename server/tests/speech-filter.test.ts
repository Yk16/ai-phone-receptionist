import { expect, it } from "vitest";
import { SpeechFilter } from "../src/voice/speechFilter.js";

it("rejects repeated fillers and unrelated video prompts despite punctuation changes", () => {
  const filter = new SpeechFilter();
  for (const fragment of ["Yeah, we did that. We did that. Ah!", "yeah we did that, we did that, ah",
    "Yeah, we did that.", "We did that.", "Ah!"]) {
    expect(filter.check(fragment, 0)).toBe("filler");
  }
  expect(filter.check("Oh, here we go. Here we go!", 0)).toBe("repetition");
  expect(filter.check("We did that on Monday", 0)).toBeUndefined();
  expect(filter.check("Don't forget to subscribe, like, comment and comment!", 0)).toBe("outro");
  expect(filter.check("Subscribe to our channel", 0)).toBe("outro");
  expect(filter.check("I would like to book an appointment.", 0)).toBeUndefined();
  expect(filter.check("Can I subscribe to reminders?", 0)).toBeUndefined();
});

it("limits playback matching and duplicate suppression to the current call and time window", () => {
  const filter = new SpeechFilter();
  const line = "What date would you like for your appointment?";
  filter.sentAudio(line, 0);
  expect(filter.check("what date would you like", 400)).toBe("echo");
  expect(new SpeechFilter().check(line, 400)).toBeUndefined();
  expect(filter.check(line, 16000)).toBeUndefined();
  expect(filter.check(line, 16900)).toBe("duplicate");
  expect(filter.check(line, 19000)).toBeUndefined();
  for (const text of ["Yes", "No", "Tomorrow", "11 am", "987 987 987 9"]) {
    expect(filter.check(text, 20000)).toBeUndefined();
    expect(filter.check(text, 23000)).toBeUndefined();
  }
});
