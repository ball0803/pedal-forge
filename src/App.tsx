import { useEffect } from "react";
import { useAppStore } from "@/state/store";
import { useKeyboard } from "@/hooks/useKeyboard";
import { APP_TAGLINE, APP_WORDMARK, BOOT_ERROR_TITLE, BOOT_MESSAGE } from "@/lib/labels";
import { ensureCustomFont } from "@/lib/customFonts";
import { MenuBar } from "@/components/MenuBar";
import { Toolbar } from "@/components/Toolbar";
import { LeftPanel } from "@/components/LeftPanel";
import { CanvasStage } from "@/components/CanvasStage";
import { InspectorPanel } from "@/components/InspectorPanel";
import { WrapPanel } from "@/components/WrapPanel";
import { StatusBar } from "@/components/StatusBar";
import { ExportDialog } from "@/components/ExportDialog";
import { SettingsDialog } from "@/components/SettingsDialog";
import { ShortcutsDialog } from "@/components/ShortcutsDialog";
import { AboutDialog } from "@/components/AboutDialog";
import { AssetPickerDialog } from "@/components/AssetPickerDialog";
import { NewProjectDialog } from "@/components/NewProjectDialog";
import { QuickAddMenu } from "@/components/QuickAddMenu";
import { Button } from "@/components/ui";
import { IconReset, IconSpinner, IconWarning, LogoMark } from "@/components/icons";

function BootScreen({ error, onRetry }: { error: string | null; onRetry: () => void }) {
  return (
    <div className="boot">
      <div
        className={error ? "boot-card boot-card--error" : "boot-card"}
        role={error ? "alert" : "status"}
        aria-live="polite"
      >
        <div className="boot-brand">
          <LogoMark size={44} />
          <div className="boot-brand-text">
            <div className="boot-wordmark">{APP_WORDMARK}</div>
            <div className="boot-tagline">{APP_TAGLINE}</div>
          </div>
        </div>
        {error ? (
          <div className="boot-error">
            <div className="boot-error-head">
              <IconWarning size={16} />
              <span>{BOOT_ERROR_TITLE}</span>
            </div>
            <p className="boot-error-message selectable">{error}</p>
            <div className="boot-error-actions">
              <Button variant="primary" icon={<IconReset size={15} />} onClick={onRetry}>
                Retry
              </Button>
            </div>
          </div>
        ) : (
          <div className="boot-loading">
            <IconSpinner size={16} />
            <span>{BOOT_MESSAGE}</span>
          </div>
        )}
      </div>
    </div>
  );
}

export function App() {
  const project = useAppStore((s) => s.project);
  const bootError = useAppStore((s) => s.bootError);
  const dialog = useAppStore((s) => s.dialog);
  const bootstrap = useAppStore((s) => s.bootstrap);
  const labelFontKey = useAppStore((s) =>
    (s.project?.labels ?? [])
      .map((label) => label.font_file ?? "")
      .filter(Boolean)
      .join("|"),
  );
  const showWrap = useAppStore((s) => {
    if (s.selection.kind === "enclosure") {
      return true;
    }
    return (
      s.selection.kind === "layers" &&
      s.selection.refs.some((ref) => ref.kind === "enclosure")
    );
  });

  useKeyboard();

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    for (const file of labelFontKey.split("|")) {
      if (file) {
        void ensureCustomFont(file);
      }
    }
  }, [labelFontKey]);

  if (!project) {
    return (
      <BootScreen
        error={bootError}
        onRetry={() => {
          void useAppStore.getState().bootstrap();
        }}
      />
    );
  }

  return (
    <div className="app">
      <MenuBar />
      <Toolbar />
      <main className="workspace">
        <LeftPanel />
        <CanvasStage />
        <div className="right-column">
          {showWrap && <WrapPanel />}
          <InspectorPanel />
        </div>
      </main>
      <StatusBar />
      {dialog === "newProject" && <NewProjectDialog />}
      {dialog === "export" && <ExportDialog />}
      {dialog === "settings" && <SettingsDialog />}
      {dialog === "shortcuts" && <ShortcutsDialog />}
      {dialog === "about" && <AboutDialog />}
      {dialog === "assetPicker" && <AssetPickerDialog />}
      <QuickAddMenu />
    </div>
  );
}
