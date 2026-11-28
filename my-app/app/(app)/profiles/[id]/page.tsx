import Link from "next/link";
import { notFound } from "next/navigation";
import { Settings } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChatPanel } from "@/components/chat/chat-panel";
import { db } from "@/lib/db";
import { voiceProvider } from "@/lib/voice/provider";
import { MemoryCard } from "@/components/memory-card";
import { formatReading, READING_LABEL } from "@/lib/memory/readings";
import { addDaysYmd, hhmmInZone, ymdInZone } from "@/lib/schedule/time";
import { getMemory } from "@/lib/services/memory";
import { requireSessionUser } from "@/lib/session";

const FOOD_LABEL = {
  BEFORE_FOOD: "Before food",
  AFTER_FOOD: "After food",
  WITH_FOOD: "With food",
  ANY: "Any time",
} as const;

export default async function ProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireSessionUser();
  const profile = await db.profile.findFirst({
    where: { id, ownerId: user.id },
    include: { medications: { where: { active: true }, orderBy: { name: "asc" } } },
  });
  if (!profile) notFound();

  // Long-term memory, with dates formatted here in the person's time zone.
  const memory = await getMemory(profile.id, 30);
  const when = (d: Date) => {
    const today = ymdInZone(new Date(), profile.timezone);
    const day = ymdInZone(d, profile.timezone);
    const time = hhmmInZone(d, profile.timezone);
    if (day === today) return `today ${time}`;
    if (day === addDaysYmd(today, -1)) return `yesterday ${time}`;
    return `${day} ${time}`;
  };
  const view = (r: (typeof memory.readings)[number]) => ({
    id: r.id,
    kind: r.kind,
    label: READING_LABEL[r.kind].en,
    display: formatReading(r).replace(`${READING_LABEL[r.kind].en} `, ""),
    when: when(r.measuredAt),
  });
  const latest = Object.values(memory.latest).map(view);
  const recent = memory.readings.map(view);
  const notes = memory.notes.map((n) => ({ id: n.id, text: n.text, when: when(n.createdAt).replace(/ \d\d:\d\d$/, "") }));

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-semibold">{profile.name}</h1>
          <div className="flex flex-wrap gap-2">
            {profile.conditions.map((c) => (
              <Badge key={c} variant="secondary" className="text-sm capitalize">
                {c}
              </Badge>
            ))}
            {profile.allergies.map((a) => (
              <Badge key={a} variant="destructive" className="text-sm">
                Allergy: {a}
              </Badge>
            ))}
          </div>
        </div>
        <Button asChild variant="outline" size="xl">
          <Link href={`/profiles/${profile.id}/settings`}>
            <Settings aria-hidden />
            Settings
          </Link>
        </Button>
      </div>

      <ChatPanel
        profile={{
          id: profile.id,
          name: profile.name,
          language: profile.language,
          voiceSpeed: profile.voiceSpeed,
          readRepliesAloud: profile.readRepliesAloud,
        }}
        voiceProvider={voiceProvider()}
      />

      <MemoryCard profileId={profile.id} name={profile.name} latest={latest} recent={recent} notes={notes} />

      <section className="flex flex-col gap-4">
        <h2 className="text-2xl font-semibold">Medicines</h2>
        {profile.medications.length === 0 ? (
          <p className="text-lg text-muted-foreground">No medicines added yet.</p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2">
            {profile.medications.map((m) => (
              <li key={m.id}>
                <Card>
                  <CardHeader>
                    <CardTitle className="text-xl">
                      {m.name} <span className="font-normal">{m.strength}</span>
                    </CardTitle>
                    <CardDescription className="text-base">
                      {m.frequency} · {FOOD_LABEL[m.foodRelation]}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-wrap gap-2 text-lg">
                    {m.timesOfDay.map((t) => (
                      <Badge key={t} variant="outline" className="text-base">
                        {t}
                      </Badge>
                    ))}
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
