import { describe, expect, it } from "vitest";
import { voice } from "./fakeSpeech";
import { chosenVoice, voiceLabel } from "./voices";

const words = { male: "male", female: "female" };

describe("the voice of a book", () => {
  const american = voice("Ann", "en-US", { default: true });
  const british = voice("Bea", "en-GB");
  const indian = voice("Cam", "en_IN");

  it("is the one the user chose, whatever the book declares", () => {
    expect(chosenVoice([american, british], "Ann", "en-GB")).toBe(american);
  });

  it("is, without a choice, one with the accent the book declares", () => {
    expect(chosenVoice([american, british], undefined, "en-GB")).toBe(british);
    expect(chosenVoice([american, indian], undefined, "en-in")).toBe(indian);
    // A choice that is not installed anymore counts as none.
    expect(chosenVoice([american, british], "Gone", "en_gb")).toBe(british);
  });

  it("prefers the default of the system among voices of that accent", () => {
    const other = voice("Dot", "en-US");
    expect(chosenVoice([other, american], undefined, "en-US")).toBe(american);
  });

  it("is the default of the system when the accent says nothing", () => {
    for (const declared of [null, "en", "eng", "en-AU", "??"]) {
      expect(chosenVoice([british, american], undefined, declared)).toBe(american);
    }
  });
});

describe("the label of a voice", () => {
  const ann = voice("Ann", "en-US");

  it("says the gender the system knows", () => {
    expect(voiceLabel(ann, "female", words)).toBe("Ann (en-US) · female");
    expect(voiceLabel(ann, "male", words)).toBe("Ann (en-US) · male");
  });

  it("shows only the name and accent without it", () => {
    expect(voiceLabel(ann, undefined, words)).toBe("Ann (en-US)");
  });
});
