const channels = new WeakMap<object, Map<string, Set<() => void>>>();

function listen(channel: object | undefined, tableId: string, callback: () => void): () => void {
  if (!channel) return () => {};
  let tables = channels.get(channel);
  if (!tables) channels.set(channel, (tables = new Map()));
  let listeners = tables.get(tableId);
  if (!listeners) tables.set(tableId, (listeners = new Set()));
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
    if (!listeners.size) tables.delete(tableId);
  };
}

function notify(channel: object | undefined, tableId: string, sender: () => void): void {
  if (!channel) return;
  channels
    .get(channel)
    ?.get(tableId)
    ?.forEach((listener) => {
      if (listener !== sender) listener();
    });
}

export { listen, notify };
