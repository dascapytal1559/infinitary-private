// Stand-in for `codesign` and `security` in the go-live tests, over real
// certificates: `node go-live-signing.mjs <keychain folder> <codesign|security> ...`.
// The folder holds each certificate as `<sha1>.pem`. A file or bundle signed
// here keeps its certificate and its requirement beside it, and a requirement
// is evaluated against that certificate as codesign would, except that every
// certificate counts as Apple's: only Apple can issue one that is.
import { X509Certificate } from "node:crypto";
import { copyFileSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [keychain, tool, ...args] = process.argv.slice(2);
const after = (flag) => args[args.indexOf(flag) + 1];
const certificate = (path) => {
  const { subject, fingerprint, validTo } = new X509Certificate(readFileSync(path, "utf8"));
  const name = Object.fromEntries(subject.split("\n").map((part) => part.split(/=(.*)/s)));
  return { name, sha1: fingerprint.replaceAll(":", ""), ends: Date.parse(validTo) };
};

/** One clause of a requirement, in the forms the script and codesign's default write. */
function meets(clause, { name, sha1 }) {
  const development = name.CN.startsWith("Apple Development: ");
  const quoted = /^(.*?) ?=? ?H?"([^"]*)"$/.exec(clause);
  switch (quoted ? quoted[1] : clause) {
    case "identifier":
      return quoted[2] === "com.getinfinitary.infinitary";
    case "anchor apple generic":
      return true;
    case "certificate 1[field.1.2.840.113635.100.6.2.1] exists":
      return development;
    case "certificate leaf[subject.CN]":
      return quoted[2] === name.CN;
    case "certificate leaf[subject.OU]":
      return quoted[2] === name.OU;
    case "certificate leaf":
      return quoted[2] === sha1;
    default:
      throw new Error(`a clause this stand-in does not know: ${clause}`);
  }
}

if (tool === "security") {
  const held = readdirSync(keychain).map((file) => join(keychain, file));
  if (args[0] === "find-identity") {
    for (const { name, sha1, ends } of held.map(certificate))
      if (ends > Date.now()) console.log(`  1) ${sha1} "${name.CN}"`);
  } else {
    for (const path of held)
      if (certificate(path).name.CN.includes(after("-c"))) console.log(readFileSync(path, "utf8"));
  }
} else {
  const target = args.at(-1);
  const signature = statSync(target).isDirectory() ? join(target, "Contents", "signature") : target;
  if (args.includes("--sign")) {
    const signer = join(keychain, `${after("--sign")}.pem`);
    copyFileSync(signer, `${signature}.pem`);
    const byDefault = `=designated => identifier "com.getinfinitary.infinitary" and anchor apple generic and certificate leaf[subject.CN] = "${certificate(signer).name.CN}" and certificate 1[field.1.2.840.113635.100.6.2.1] exists`;
    const given = args.includes("--requirements") ? after("--requirements") : byDefault;
    writeFileSync(`${signature}.requirement`, given.replace("=designated => ", ""));
  } else {
    const rule = args.find((arg) => arg.startsWith("-R="))?.slice(3);
    const signer = certificate(`${signature}.pem`);
    if (rule && !rule.split(" and ").every((clause) => meets(clause, signer))) process.exit(3);
  }
}
