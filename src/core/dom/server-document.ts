/** Documents owned by the synchronous renderer, where event-driven features stay idle. */
export const serverDocuments = new WeakSet<Document>();
