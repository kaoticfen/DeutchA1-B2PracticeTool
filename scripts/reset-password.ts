/**
 * Reset a user's login password.
 *
 *   npm run user:reset-password                  # picks the only user, or lists them
 *   npm run user:reset-password -- you@mail.com  # a specific user
 *
 * The new password is read from the terminal with input hidden, so it never
 * lands in shell history. When stdin is not a TTY (piped), the first line is used.
 */

import bcrypt from "bcryptjs";
import readline from "node:readline";
import { prisma } from "../lib/db";

const MIN_LENGTH = 8; // matches the setup wizard (lib/actions/auth-actions.ts)

function promptHidden(question: string): Promise<string> {
  const stdin = process.stdin;
  if (!stdin.isTTY) {
    // Piped input: read one line.
    const rl = readline.createInterface({ input: stdin });
    return new Promise((resolve) => {
      rl.once("line", (line) => {
        rl.close();
        resolve(line);
      });
      rl.once("close", () => resolve(""));
    });
  }

  process.stdout.write(question);
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding("utf8");

  return new Promise((resolve) => {
    let value = "";
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n" || ch === "\u0004") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off("data", onData);
          process.stdout.write("\n");
          resolve(value);
          return;
        }
        if (ch === "\u0003") {
          // Ctrl+C
          stdin.setRawMode(false);
          process.stdout.write("\n");
          process.exit(130);
        }
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else value += ch;
      }
    };
    stdin.on("data", onData);
  });
}

async function main() {
  const emailArg = process.argv[2]?.trim().toLowerCase();

  let user;
  if (emailArg) {
    user = await prisma.user.findUnique({ where: { email: emailArg } });
    if (!user) {
      console.error(`No user with email "${emailArg}".`);
      process.exitCode = 1;
      return;
    }
  } else {
    const users = await prisma.user.findMany({ select: { id: true, email: true, name: true } });
    if (users.length === 0) {
      console.error("There are no users yet. Visit /setup in the app to create one.");
      process.exitCode = 1;
      return;
    }
    if (users.length > 1) {
      console.error("Several users exist. Pass the email of the one to reset:");
      for (const u of users) console.error(`  ${u.email}  (${u.name})`);
      console.error("\n  npm run user:reset-password -- <email>");
      process.exitCode = 1;
      return;
    }
    user = await prisma.user.findUniqueOrThrow({ where: { id: users[0].id } });
  }

  console.log(`Resetting password for ${user.email} (${user.name})`);

  const password = await promptHidden("New password: ");
  if (password.length < MIN_LENGTH) {
    console.error(`Password must be at least ${MIN_LENGTH} characters. Nothing changed.`);
    process.exitCode = 1;
    return;
  }
  if (process.stdin.isTTY) {
    const confirm = await promptHidden("Confirm password: ");
    if (confirm !== password) {
      console.error("Passwords do not match. Nothing changed.");
      process.exitCode = 1;
      return;
    }
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await bcrypt.hash(password, 10) },
  });
  console.log("Password updated. You can now sign in with the new password.");
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
