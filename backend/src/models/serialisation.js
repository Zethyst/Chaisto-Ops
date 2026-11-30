/**
 * Every document serialises with an `id` alongside `_id`.
 *
 * Mongoose writes `_id`, the app's types all declare `id`, and nothing
 * bridged the two. A screen reading `item.id` got undefined, sent it in the
 * URL, and the route turned the resulting CastError into a generic 500 — which
 * is how "Could not record supply" happened with nothing wrong in the request.
 *
 * The codebase had been absorbing this one call site at a time: thirteen
 * places were already written `thing.id || thing._id`, and the ones nobody had
 * hit yet were still broken. This sets the default once, globally, so `id` is
 * always there. `_id` stays, so those existing fallbacks keep working.
 *
 * Required for its side effect, before anything serialises a document.
 */
const mongoose = require('mongoose');

mongoose.set('toJSON', { virtuals: true });
mongoose.set('toObject', { virtuals: true });

module.exports = mongoose;
