import { useCallback } from "react";
import { Link } from "react-router-dom";

import PageLayout, { PageHeader } from "@site/builder/components/layout/PageLayout.jsx";
import { useBuilder } from "@site/builder/state/BuilderProvider.jsx";

import HostingView, { StatusPill } from "./HostingView.jsx";
import { DESKTOP_DOCS } from "../docs.js";
import { generateBuilderBot } from "./generate.js";
import { useBot } from "./store.js";

/* DisFuse Builder's Hosting page: /workspace/hosting. */
export default function BuilderHostingPage() {
  const { project, getBuilder, catalog, paths, flush } = useBuilder();
  const bot = useBot(project?._id);

  const generate = useCallback(async () => {
    /* Saved first, so what runs is also what's on your account. */
    await flush?.();
    return generateBuilderBot({ project, builder: getBuilder(), catalog });
  }, [catalog, flush, getBuilder, project]);

  if (!window.disfuse)
    return (
      <PageLayout crumbs={[{ label: "Hosting" }]}>
        <PageHeader icon="fa-solid fa-server" color="#35d0a0" title="Hosting" subtitle="Hosting is part of the DisFuse desktop app." docs={DESKTOP_DOCS.intro} />
      </PageLayout>
    );

  return (
    <PageLayout crumbs={[{ label: "Hosting", icon: "fa-solid fa-server" }]} wide>
      <PageHeader
        icon="fa-solid fa-server"
        color="#35d0a0"
        eyebrow="Run it on this computer"
        title={
          <>
            Hosting <StatusPill bot={bot} />
          </>
        }
        subtitle="Start your bot right here. It keeps running while DisFuse is open, even on other pages or projects."
        docs={DESKTOP_DOCS.hosting}
      />
      <div className="dfh-builder">
        <HostingView
          botId={String(project._id)}
          name={project.name}
          kind="builder"
          route={`${paths.workspace}/hosting`}
          generate={generate}
          renderWarning={(w) =>
            w.to ? (
              <Link to={`${paths.workspace}/${w.to}`}>
                {w.where && <small>{w.where}</small>}
                {w.message}
              </Link>
            ) : (
              <>
                {w.where && <small>{w.where}</small>}
                {w.message}
              </>
            )
          }
        />
      </div>
    </PageLayout>
  );
}
