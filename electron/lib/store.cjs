const fs = require("node:fs");
const path = require("node:path");
const { app } = require("electron");

/* A small JSON file in the app's data folder. Writes are atomic (write
   to a temp file, then rename), so a crash mid-write can't leave a
   half-written settings file behind. */
class Store {
  constructor(name, defaults = {}) {
    this.file = path.join(app.getPath("userData"), `${name}.json`);
    this.defaults = defaults;
    this.data = { ...defaults };
    try {
      this.data = { ...defaults, ...JSON.parse(fs.readFileSync(this.file, "utf8")) };
    } catch {
      /* First run, or an unreadable file: start from the defaults. */
    }
    this.timer = null;
  }

  get(key) {
    return key === undefined ? { ...this.data } : this.data[key];
  }

  set(patch) {
    this.data = { ...this.data, ...patch };
    this.save();
    return this.get();
  }

  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 150);
  }

  flush() {
    clearTimeout(this.timer);
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
      fs.renameSync(tmp, this.file);
    } catch (error) {
      console.error(`Couldn't save ${this.file}:`, error);
    }
  }
}

module.exports = { Store };
