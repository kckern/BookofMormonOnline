export const channelRoom = (url: string) => 'channel:' + url;
export const publicChannelRoom = (url: string) => 'public:' + url;
export const userRoom = (id: string) => 'user:' + id;

const pending = new Map<string, Set<Set<string>>>();

export function invalidateAdmissions(userId: string, channelUrl: string) {
  for (const excluded of pending.get(userId) ?? []) excluded.add(channelUrl);
}

export async function withAdmission<T>(userId: string, work: (excluded: Set<string>) => Promise<T>): Promise<T> {
  const requests = pending.get(userId) ?? new Set<Set<string>>();
  const excluded = new Set<string>();
  pending.set(userId, requests.add(excluded));
  try {
    return await work(excluded);
  } finally {
    requests.delete(excluded);
    if (!requests.size) pending.delete(userId);
  }
}
