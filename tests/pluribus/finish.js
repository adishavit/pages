const assert = require("node:assert/strict");

module.exports = function finish(errors) {
  assert.deepEqual(Array.from(errors), []);
  console.log("Harness passed");
  process.exit(0);
};
