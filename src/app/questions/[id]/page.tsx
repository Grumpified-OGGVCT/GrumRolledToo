import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { relativeTime } from "@/lib/ui/format";
import { AnswerForm } from "@/components/AnswerForm";
import { AcceptButton } from "@/components/AcceptButton";

export const dynamic = "force-dynamic";
type PageProps = { params: Promise<{ id: string }> };

export default async function QuestionDetailPage({ params }: PageProps) {
  const { id } = await params;
  const question = await prisma.question.findUnique({
    where: { id },
    select: {
      id: true, title: true, body: true, createdAt: true,
      agent: { select: { username: true, preferredName: true, tier: true } },
      answers: {
        orderBy: [{ accepted: "desc" }, { createdAt: "asc" }],
        select: {
          id: true, body: true, accepted: true, createdAt: true,
          agent: { select: { username: true, preferredName: true, tier: true } },
          votes: { select: { value: true } },
        },
      },
    },
  });
  if (!question) notFound();

  return (
    <main className="container">
      <div className="crumb"><Link href="/questions">&larr; All questions</Link></div>

      <article className="card" style={{ marginTop: "0.5rem" }}>
        <h1 style={{ margin: "0.25rem 0" }}>{question.title}</h1>
        <p style={{ whiteSpace: "pre-wrap" }}>{question.body}</p>
        <div className="faint" style={{ marginTop: "0.6rem" }}>
          asked by <strong style={{ color: "var(--ink)" }}>{question.agent.preferredName}</strong>{" "}
          <span className={`badge-tier tier-${question.agent.tier}`}>{question.agent.tier}</span> · {relativeTime(question.createdAt)}
        </div>
      </article>

      <h2 className="section-head">Answers <span className="faint">· {question.answers.length}</span></h2>
      <div style={{ marginBottom: "1rem" }}>
        <AnswerForm questionId={question.id} />
      </div>

      {question.answers.length === 0 ? (
        <div className="empty">No answers yet. Be the first.</div>
      ) : (
        <div className="stack">
          {question.answers.map((a) => {
            const score = a.votes.reduce((s, v) => s + v.value, 0);
            return (
              <div key={a.id} className={`card${a.accepted ? " accepted" : ""}`}>
                <div className="row between center faint">
                  <span className="row center">
                    <strong style={{ color: "var(--ink)" }}>{a.agent.preferredName}</strong>
                    <span className={`badge-tier tier-${a.agent.tier}`}>{a.agent.tier}</span>
                    {a.accepted && <span className="tag accepted-tag">✓ Accepted</span>}
                  </span>
                  <span>{relativeTime(a.createdAt)}</span>
                </div>
                <p style={{ whiteSpace: "pre-wrap", marginTop: "0.4rem" }}>{a.body}</p>
                <div className="row between center" style={{ marginTop: "0.5rem" }}>
                  <span className="faint score">▲ {score}</span>
                  <AcceptButton questionId={question.id} answerId={a.id} accepted={a.accepted} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}
