import { createHash } from 'node:crypto';
import type { Kysely } from 'kysely';
import type { DB } from '../../codegen/db.js';
import type { MessageDTO } from './dto.js';
import { getMessage, postMessage } from './messages.js';

type SendParams = Parameters<typeof postMessage>[1];
type SendReceipt = {
  user_id: string;
  channel_url: string;
  client_message_id: string;
  payload_hash: string;
  message_id: string | null;
};

function fingerprint(params: SendParams): string {
  const { message, link, highlights, customType, data, parentMessageId } = params;
  const payload = JSON.stringify([
    message, link && [link.type, link.target, link.aux], highlights ?? [],
    customType ?? '', data, parentMessageId,
  ]);
  return createHash('sha256').update(payload).digest('hex');
}

export async function postMessageOnce(
  db: Kysely<DB>,
  params: SendParams,
  clientMessageId?: string,
  reauthorize?: (trx: Kysely<DB>) => Promise<SendParams['metadata']>,
): Promise<{ message: MessageDTO; inserted: boolean }> {
  if (clientMessageId === undefined) {
    return { message: await postMessage(db, params), inserted: true };
  }

  const { userId, channelUrl } = params;
  const hash = fingerprint(params);
  const key = { user_id: userId, channel_url: channelUrl, client_message_id: clientMessageId };

  return db.transaction().setIsolationLevel('serializable').execute(async trx => {
    await trx.selectFrom('messenger_channels').select('channel_url')
      .where('channel_url', '=', channelUrl).forUpdate().executeTakeFirstOrThrow();
    const metadata = reauthorize ? await reauthorize(trx) : params.metadata;
    const receipts = trx.withTables<{ messenger_send_receipts: SendReceipt }>();
    await receipts.insertInto('messenger_send_receipts')
      .values({ ...key, payload_hash: hash, message_id: null })
      .onDuplicateKeyUpdate(eb => ({ payload_hash: eb.ref('payload_hash') }))
      .execute();
    const receipt = await receipts.selectFrom('messenger_send_receipts')
      .select(['payload_hash', 'message_id']).where(eb => eb.and(key))
      .forUpdate().executeTakeFirstOrThrow();
    if (receipt.payload_hash !== hash) {
      throw new Error('clientMessageId already used with a different payload');
    }
    if (receipt.message_id !== null) {
      const message = await getMessage(trx, channelUrl, receipt.message_id);
      if (!message || message.user?.user_id !== userId) throw new Error('Original message unavailable');
      return { message, inserted: false };
    }

    const message = await postMessage(trx, { ...params, metadata });
    await receipts.updateTable('messenger_send_receipts')
      .set({ message_id: message.message_id }).where(eb => eb.and(key)).execute();
    return { message, inserted: true };
  });
}
