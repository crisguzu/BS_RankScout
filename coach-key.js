"use strict"
// Only the Mac collector uses this file. Neither the API nor offline exports import it.
const fs = require("node:fs")
const path = require("node:path")
const {randomUUID} = require("node:crypto")
const root = path.join(__dirname, "ranked-local")
const keyPath = path.join(root, "supercell.token")
function valid(value) {
  return /^[A-Za-z0-9_.-]{20,4096}$/.test(value)
}
function readKey() {
  let fd
  try {
    fd = fs.openSync(keyPath, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK)
    const info = fs.fstatSync(fd)
    if (!info.isFile() || info.uid !== process.getuid() || (info.mode & 0o077) || info.size > 4097)
      throw Error("Check the owner and permissions on the Coach key file.")
    const value = fs.readFileSync(fd, "utf8").trim()
    if (!valid(value)) throw Error("Invalid saved key format.")
    return value
  } catch (error) {
    if (error.code === "ENOENT") return ""
    throw error
  } finally {
    if (fd !== undefined) fs.closeSync(fd)
  }
}
function saveKey(input) {
  const value = input.trim()
  if (!valid(value)) throw Error("Invalid key format.")
  fs.mkdirSync(root, {recursive:true, mode:0o700})
  const info = fs.lstatSync(root)
  if (!info.isDirectory() || info.uid !== process.getuid()) throw Error("Unexpected data directory.")
  fs.chmodSync(root, 0o700)
  const tmp = keyPath + "." + randomUUID() + ".tmp"
  try {
    fs.writeFileSync(tmp, value + "\n", {flag:"wx", mode:0o600, flush:true})
    fs.renameSync(tmp, keyPath)
  } finally {
    fs.rmSync(tmp, {force:true})
  }
  if (readKey() !== value) throw Error("Could not verify saved key.")
}
if (require.main === module) {
  try {
    saveKey(fs.readFileSync(0, "utf8"))
    console.log("Saved and verified the private Coach key file.")
  } catch {
    console.error("Could not save the key. Check the token format and ranked-local permissions.")
    process.exitCode = 1
  }
}
module.exports = {readKey, saveKey, keyPath, valid}
