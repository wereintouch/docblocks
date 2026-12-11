/** Parse incoming socket messages, send replies, and deliver updates before recording them. */
import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import { applyAwarenessUpdate } from "y-protocols/awareness";
import type { Awareness } from "y-protocols/awareness";
import * as sync from "y-protocols/sync";
import * as Y from "yjs";

import {
  MESSAGE_AWARENESS,
  MESSAGE_QUERY_AWARENESS,
  MESSAGE_SYNC,
  buildAwarenessFrame,
  concatFrames,
} from "../ws-frames";
import type { WsLike } from "./models";
import { swallowDecodeError } from "./parse";

/**
 * One socket message's parse (null = a malformed frame, dropped whole). The
 * sync step2/update bytes are collected, not applied: the apply stands the
 * delivery (see handleIncomingMessage). The step1 (state vector query) is
 * fully handled here — it carries no update bytes, and its reply diff is
 * computed over the aggregate document. `markSyncReceived` stands
 * called on the first received document state (a step2 or an update) — even
 * when a later frame is malformed and the batch is dropped.
 */
function parseFrame(
  frame: Uint8Array,
  aggregateDoc: Y.Doc,
  awareness: Awareness,
  markSyncReceived: () => void
): { replies: Uint8Array[]; updates: Uint8Array[] } | null {
  const decoder = decoding.createDecoder(frame);
  const replies: Uint8Array[] = [];
  const updates: Uint8Array[] = [];
  try {
    // A socket message may carry several concatenated frames.
    while (decoding.hasContent(decoder)) {
      const type = decoding.readVarUint(decoder);
      if (type === MESSAGE_SYNC) {
        const syncMsgPos = decoder.pos; // right after the frame type
        const syncType = decoding.readVarUint(decoder);
        if (syncType === sync.messageYjsSyncStep2 || syncType === sync.messageYjsUpdate) {
          // Observing a sync payload enables replay; its bytes are recorded only after delivery.
          markSyncReceived();
          updates.push(decoding.readVarUint8Array(decoder));
        } else if (syncType === sync.messageYjsSyncStep1) {
          const reply = encoding.createEncoder();
          encoding.writeVarUint(reply, MESSAGE_SYNC);
          // readSyncMessage reads the sync type itself: rewind the shared
          // decoder to right after the frame type so it consumes the
          // payload. Left unconsumed, the payload's bytes stand re-parsed
          // as the next concatenated frame (the batch's silent drop, the
          // built reply with it).
          decoder.pos = syncMsgPos;
          sync.readSyncMessage(decoder, reply, aggregateDoc, aggregateDoc, swallowDecodeError);
          // The length 1 is the frame's type byte only (the readSyncMessage
          // wrote no payload — the empty doc's state vector has no
          // payload): an empty reply stands unsent (the peer's own
          // vector stands over the next exchange).
          if (encoding.length(reply) > 1) replies.push(encoding.toUint8Array(reply));
        } else {
          return null; // An unsupported sync type makes the batch malformed.
        }
      } else if (type === MESSAGE_AWARENESS) {
        applyAwarenessUpdate(awareness, decoding.readVarUint8Array(decoder), null);
      } else if (type === MESSAGE_QUERY_AWARENESS) {
        replies.push(buildAwarenessFrame(awareness, [awareness.clientID]));
      }
      // auth and unknown types are ignored (forward compatibility)
    }
  } catch {
    return null; // malformed frame: drop the rest of the batch, keep the connection
  }
  return { replies, updates };
}

/**
 * One incoming socket message's handling. The client-side frame budget: an
 * oversized message is dropped whole (not decoded or applied) — bounds the
 * per-message decode/apply work. Send replies as one message. Record each
 * update in both documents only after all listeners accept it. Listener
 * exceptions propagate and leave the aggregate state vector behind so the
 * next exchange can resend the missed bytes.
 */
function handleIncomingMessage(
  frame: Uint8Array,
  socket: WsLike | null,
  maxFrameBytes: number,
  aggregateDoc: Y.Doc,
  remoteDoc: Y.Doc,
  awareness: Awareness,
  updateListeners: Set<(bytes: Uint8Array) => void>,
  markSyncReceived: () => void
): void {
  if (socket === null) return;
  // The client-side frame budget: an oversized message is dropped whole
  // (not decoded or applied) — bounds the per-message decode/apply work.
  if (frame.byteLength > maxFrameBytes) return;
  const parsed = parseFrame(frame, aggregateDoc, awareness, markSyncReceived);
  if (parsed === null) return; // malformed frame: drop the batch, keep the connection
  const out = concatFrames(parsed.replies);
  if (out !== null) socket.send(out);
  for (const bytes of parsed.updates) {
    emitUpdate(updateListeners, bytes);
    Y.applyUpdate(aggregateDoc, bytes);
    // Yjs retains pending wire updates even when their dependencies are only known locally.
    Y.applyUpdate(remoteDoc, bytes);
  }
}

/** The update listeners' emit (the snapshot: a listener may unsubscribe mid-emit). */
function emitUpdate(listeners: Set<(bytes: Uint8Array) => void>, bytes: Uint8Array): void {
  for (const cb of [...listeners]) cb(bytes);
}

export { handleIncomingMessage };
