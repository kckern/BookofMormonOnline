export function newestFirst(a, b) {
  return b.createdAt - a.createdAt ||
    String(b.messageId).padStart(11, '0').localeCompare(String(a.messageId).padStart(11, '0'))
}

export function applyReplyChanges(root, changes) {
  const info = root.threadInfo
  const ids = new Set(info?.replyIds || [])
  const users = [...(info?.mostRepliedUsers || [])]
  let count = info?.replyCount || 0
  let changed = false
  for (const [id, reply] of changes) {
    if (!reply) {
      if (!ids.delete(id)) continue
      count--
    } else {
      if (String(reply.parentMessageId) !== String(root.messageId) || ids.has(id)) continue
      ids.add(id)
      count++
      if (reply.sender && !users.some(user => user.userId === reply.sender.userId)) users.unshift(reply.sender)
    }
    changed = true
  }
  return changed ? { ...root, threadInfo: {
    replyCount: count, replyIds: [...ids], mostRepliedUsers: count ? users.slice(0, 3) : []
  } } : root
}

export function mergeStudyPage(channelUrl, parentMessageId, current, incoming) {
  const rows = new Map()
  for (const row of [...current, ...incoming]) {
    if (row.channelUrl !== channelUrl || String(row.parentMessageId || '') !== String(parentMessageId || '')) continue
    const id = String(row.messageId)
    if ((rows.get(id)?.updatedAt || 0) > (row.updatedAt || 0)) continue
    rows.set(id, row)
  }
  return [...rows.values()].sort(newestFirst)
}
