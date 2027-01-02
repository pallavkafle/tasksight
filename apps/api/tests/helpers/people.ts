import { Types } from "mongoose";
import { User } from "../../src/models/User";
import { startSession } from "../../src/modules/auth/sessions";
import { signAccessToken } from "../../src/modules/auth/tokens";

export interface Person {
  id: string;
  auth: string;
}

// A signed-in user without the slow password hash. Registration itself is tested in auth.test.ts.
export async function makePerson(name = "Person"): Promise<Person> {
  const id = new Types.ObjectId();
  await User.create({ _id: id, name, email: `${id}@test.local`, passwordHash: "unused" });
  const { sid } = await startSession(String(id), undefined);
  return { id: String(id), auth: `Bearer ${await signAccessToken(String(id), sid)}` };
}
