// Image imports resolve to a filename at runtime; under Jest they only need to
// be something requireable, or the PNG itself reaches babel and fails to parse.
module.exports = 'test-file-stub';
