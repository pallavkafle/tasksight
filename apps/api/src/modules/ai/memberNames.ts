import mongoose from "mongoose";
import { User } from "../../models/User";
import { WorkspaceMember } from "../../models/WorkspaceMember";

/** Swaps the names of workspace members for "Member 1", "Member 2" and so on, and back. */
export interface MemberNames {
  aliasOf(userId: string): string | undefined;
  hide(text: string): string;
  reveal(text: string): string;
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function memberNames(members: readonly { id: string; name: string }[]): MemberNames {
  const aliases = new Map(members.map((member, i) => [member.id, `Member ${i + 1}`]));
  const byAlias = new Map(members.map((member, i) => [`member ${i + 1}`, member.name]));

  // People usually ask about "Asha", not "Asha Rai". A first name two members share stays as typed,
  // because it is not clear who is meant.
  // shortcut: a first name that is also a word ("Will", "May") is swapped there too; compare the
  // letter case if that ever spoils answers.
  const written = new Map<string, string>();
  const shared = new Set<string>();
  for (const member of members) {
    const alias = aliases.get(member.id)!;
    const full = member.name.trim().toLowerCase();
    for (const name of new Set([full, full.split(/\s+/)[0]!])) {
      if (written.has(name)) shared.add(name);
      else if (name) written.set(name, alias);
    }
  }
  for (const name of shared) written.delete(name);

  const longestFirst = [...written.keys()].sort((a, b) => b.length - a.length);
  const pattern = longestFirst.length
    ? new RegExp(
        `(?<![\\p{L}\\p{N}])(?:${longestFirst.map(escapeRegExp).join("|")})(?![\\p{L}\\p{N}])`,
        "giu",
      )
    : null;

  return {
    aliasOf: (userId) => aliases.get(userId),
    hide: (text) =>
      pattern ? text.replace(pattern, (name) => written.get(name.toLowerCase()) ?? name) : text,
    reveal: (text) =>
      text.replace(/\bmember \d+\b/gi, (alias) => byAlias.get(alias.toLowerCase()) ?? alias),
  };
}

export async function loadMemberNames(workspaceId: string): Promise<MemberNames> {
  const members = await WorkspaceMember.find({ workspaceId }).select("userId").sort({ _id: 1 });
  const users = await User.find({
    _id: mongoose.trusted({ $in: members.map((member) => member.userId) }),
  }).select("name");
  const names = new Map(users.map((user) => [user.id as string, user.name]));
  return memberNames(
    members.map(({ userId }) => ({ id: String(userId), name: names.get(String(userId)) ?? "" })),
  );
}
