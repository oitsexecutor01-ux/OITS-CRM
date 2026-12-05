import Link from "next/link";
import { HomeIcon, CompassIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";

export function NotFound() {
  return (
    <main aria-labelledby="not-found-title" className="relative flex min-h-screen min-h-svh w-full items-center justify-center overflow-hidden bg-background text-foreground">
      <Empty>
        <EmptyHeader>
          <EmptyTitle className="mask-b-from-20% mask-b-to-80% text-9xl font-extrabold">
            <h1 id="not-found-title">404<span className="sr-only"> — Page not found</span></h1>
          </EmptyTitle>
          <EmptyDescription className="-mt-8 text-foreground/80">
            The page you&apos;re looking for might have been <br className="hidden sm:block" />
            moved or doesn&apos;t exist.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <div className="flex flex-wrap justify-center gap-2">
            <Button asChild>
              <Link href="/">
                <HomeIcon className="mr-2 size-4" data-icon="inline-start" aria-hidden="true" />
                Go Home
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/data">
                <CompassIcon className="mr-2 size-4" data-icon="inline-start" aria-hidden="true" />
                Explore
              </Link>
            </Button>
          </div>
        </EmptyContent>
      </Empty>
    </main>
  );
}
