const serverDocuments = new WeakSet();
export const markServerDocument = (document) => { serverDocuments.add(document); };
export const isServerDocument = (document) => serverDocuments.has(document);
