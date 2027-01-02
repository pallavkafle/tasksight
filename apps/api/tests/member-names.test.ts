import { describe, expect, it } from "vitest";
import { memberNames } from "../src/modules/ai/memberNames";

const names = memberNames([
  { id: "a", name: "Asha Rai" },
  { id: "b", name: "Ram K. (dev)" },
  { id: "c", name: "आशा" },
  { id: "d", name: "Sam Lee" },
  { id: "e", name: "Sam Roy" },
]);

describe("memberNames", () => {
  it("hides full names and first names in any letter case", () => {
    expect(names.hide("What is asha doing? Is ASHA RAI late?")).toBe(
      "What is Member 1 doing? Is Member 1 late?",
    );
    expect(names.hide("Ask Ram K. (dev), Ram's task and आशा")).toBe(
      "Ask Member 2, Member 2's task and Member 3",
    );
  });

  it("hides whole words only", () => {
    expect(names.hide("Rambo ashaar Ashas")).toBe("Rambo ashaar Ashas");
  });

  it("keeps a first name that two members share, but hides their full names", () => {
    expect(names.hide("Is Sam or Sam Lee free?")).toBe("Is Sam or Member 4 free?");
  });

  it("puts the names back into the answer, and leaves unknown numbers alone", () => {
    expect(names.reveal("Member 1 and **member 2** help Member 9 and Member 12.")).toBe(
      "Asha Rai and **Ram K. (dev)** help Member 9 and Member 12.",
    );
  });

  it("works without members or with an empty name", () => {
    expect(memberNames([]).hide("Hello")).toBe("Hello");
    expect(memberNames([{ id: "x", name: "" }]).hide("Hello there")).toBe("Hello there");
  });
});
