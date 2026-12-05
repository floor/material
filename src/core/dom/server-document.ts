// Server documents have no layout and never run an observer or a frame.
const serverDocuments = new WeakSet<Document>();

export const markServerDocument = (document: Document): void => { serverDocuments.add(document); };
export const isServerDocument = (document: Document): boolean => serverDocuments.has(document);
