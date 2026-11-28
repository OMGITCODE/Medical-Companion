import Link from "next/link";
import { Bell, Pill, Plus, Settings } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { requireSessionUser } from "@/lib/session";
import { listProfiles } from "@/lib/services/profiles";

export default async function DashboardPage() {
  const user = await requireSessionUser();
  const profiles = await listProfiles(user.id);

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">Your family</h1>
          <p className="text-lg text-muted-foreground">
            Choose a person to see today&apos;s medicines.
          </p>
        </div>
        <Button asChild size="xl">
          <Link href="/profiles/new">
            <Plus aria-hidden />
            Add a person
          </Link>
        </Button>
      </div>

      {profiles.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">No profiles yet</CardTitle>
            <CardDescription className="text-base">
              Add a profile for each person you look after, like Mom or Dad.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <ul className="grid gap-5 sm:grid-cols-2">
          {profiles.map((p) => (
            <li key={p.id}>
              <Card className="h-full">
                <CardHeader>
                  <CardTitle className="text-2xl">{p.name}</CardTitle>
                  <CardDescription className="text-base">
                    {[p.age ? `${p.age} years` : null, p.gender].filter(Boolean).join(" · ") ||
                      "No details yet"}
                  </CardDescription>
                  <CardAction>
                    <Button asChild variant="ghost" size="icon-lg" aria-label={`${p.name} settings`}>
                      <Link href={`/profiles/${p.id}/settings`}>
                        <Settings className="size-5" aria-hidden />
                      </Link>
                    </Button>
                  </CardAction>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  {p.conditions.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {p.conditions.map((c) => (
                        <Badge key={c} variant="secondary" className="text-sm capitalize">
                          {c}
                        </Badge>
                      ))}
                    </div>
                  ) : null}
                  <div className="flex flex-wrap gap-4 text-base">
                    <span className="flex items-center gap-2">
                      <Pill className="size-5" aria-hidden />
                      {p.activeMedicationCount} active{" "}
                      {p.activeMedicationCount === 1 ? "medicine" : "medicines"}
                    </span>
                    {p.unreadAlertCount > 0 ? (
                      <span className="flex items-center gap-2 font-medium text-destructive">
                        <Bell className="size-5" aria-hidden />
                        {p.unreadAlertCount} new {p.unreadAlertCount === 1 ? "alert" : "alerts"}
                      </span>
                    ) : null}
                  </div>
                </CardContent>
                <CardFooter>
                  <Button asChild size="xl" className="w-full">
                    <Link href={`/profiles/${p.id}`}>Open {p.name}</Link>
                  </Button>
                </CardFooter>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
