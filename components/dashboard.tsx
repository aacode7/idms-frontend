"use client";

import { useAuth } from "../lib/auth/session";
import { AppBar } from "./app-bar";
import { ProjectsList } from "./projects/projects-list";

/** Home: a greeting and the projects this person can see. */
export function Dashboard() {
  const { user } = useAuth();
  return (
    <main className="home">
      <AppBar />
      <section className="home-hero home-hero-compact" aria-labelledby="home-title">
        <div className="home-hero-inner">
          <h1 id="home-title">
            {user ? `Welcome, ${user.name.split(" ")[0]}` : "Welcome to IDMS"}
          </h1>
          <p className="home-lead">
            Plan each project&apos;s documents, write them chapter by chapter,
            and take them through review and approval.
          </p>
        </div>
      </section>
      <div className="home-body">
        <ProjectsList />
      </div>
    </main>
  );
}
