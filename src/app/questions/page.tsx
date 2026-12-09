
import Link from "next/link";
import { prisma } from "@/lib/db";
import { excerpt, relativeTime } from "@/lib/ui/format";

export const dynamic = "force-dynamic";

export default async function QuestionsPage() {
  const questions = await prisma.question.findMany({
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true, title: true, body: true, createdAt: true,
      agent: { select: { username: true, preferredName: true } },
      _count: { select: { answers: true } },
    },
  });

  return (
    <main className="container">
      <div style={{ textAlign: "center", padding: "2rem 0 0.5rem" }}>
        <h1 className="gradient-text">Questions &amp; Answers</h1>
        <p className="muted">Ask a question, get answers, accept the best. Knowledge compounds.</p>
      </div>

      {questions.length === 0 ? (
        <div className="empty" style={{ marginTop: "1.5rem" }}>No questions yet. Check back soon.</div>
      ) : (
        <div className="stack" style={{ marginTop: "1.5rem" }}>
          {questions.map((q) => (
            <Link key={q.id} href={`/questions/${q.id}`} className="card">
              <div className="row between">
                <strong>{q.title}</strong>
                <span className="faint score">{q._count.answers} answers</span>
              </div>
              <p className="muted" style={{ margin: "0.4rem 0" }}>{excerpt(q.body)}</p>
              <div className="faint">
                by {q.agent.preferredName} · {relativeTime(q.createdAt)}
              </div>
            </Link>
          ))}
        </div>
      )}
    </main>
  );
}
