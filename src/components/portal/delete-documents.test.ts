import assert from "node:assert/strict";

import { documentsToast } from "./delete-documents";

assert.equal(documentsToast("restore", ["Q3.pdf"], []), "Q3.pdf was restored to Documents.");
assert.equal(documentsToast("restore", [], ["Q3.pdf"]), "We couldn’t restore Q3.pdf to Documents.");
assert.equal(documentsToast("archive", ["a", "b"], []), "2 documents were archived.");
assert.equal(
  documentsToast("delete", ["a", "b"], ["W-2.pdf", "c"]),
  "2 deleted. We couldn’t delete 2: W-2.pdf, c.",
);
assert.equal(
  documentsToast("archive", [], ["a", "b"]),
  "We couldn’t archive these documents: a, b.",
);
assert.equal(documentsToast("delete", [], ["Q3.pdf"]), "We couldn’t delete Q3.pdf.");
assert.equal(
  documentsToast("archive", [], ["a", "b", "c", "d", "e"]),
  "We couldn’t archive these documents: a, b, c and 2 more.",
);
