import type { PostRow } from '#shared/types/db'

export default defineEventHandler(async (event) => {
  await requireEditor(event)
  return useDb().prepare<[], Pick<PostRow, 'id' | 'title' | 'slug' | 'started_at' | 'ended_at'>>(
    `SELECT p.id,p.title,p.slug,COALESCE(t.start_date,p.started_at) AS started_at,
      COALESCE(t.end_date,p.ended_at) AS ended_at FROM post p
      LEFT JOIN ledger_trip t ON t.post_id=p.id ORDER BY COALESCE(t.start_date,p.started_at,p.created_at) DESC,p.id DESC`
  ).all()
})
