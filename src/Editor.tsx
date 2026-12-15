import { Component, createEffect } from 'solid-js';
import './App.css';
import { ModalTitle, createModal } from './components/Modal';
import { fileToString } from './files';
import { setShowHelp, showHelp } from './global';
import Help from './Help';
import { Menu, MenuBar, MenuItem, MenuItemSpacer } from './MenuBar';
import NewProjectForm from './NewProjectForm';
import OpenProjectForm from './OpenProjectForm';
import { SampleProjectButton } from './SampleProjectButton';
import { Command, SimpleCommand, keybindFor, nameFor } from './timeline/commands';
import { downloadFile, parseProjectData, projectToBlob } from './timeline/export';
import { newTracks } from './timeline/timeline-data';
import TimelineCanvas from './TimelineCanvas';
import { useTimeline } from './TimelineContext';
import Toolbar from './Toolbar';
import { RemapChannelsForm } from './RemapChannelsForm';
import LayoutMenu from './LayoutMenu';

const saveStatusLabels = { unsaved: '', saving: 'Saving...', saved: 'Saved' };

function Editor() {
  const ctx = useTimeline();
  const saveStatusText = () => {
    const status = ctx.remoteSaveStatus();
    return status.state === 'error' ? String(status.error) : saveStatusLabels[status.state];
  };

  createEffect(() => {
    document.querySelector('title')!.innerHTML = `${ctx.projectName()} | Shimmer Editor`;
  });

  const handleCommand = (c: Command) => {
    ctx.timeline.execute(c);
  };

  const [NewProjectModal, modal] = createModal();
  const [OpenProjectModal, openModal] = createModal();
  const [LayoutModal, layoutModal] = createModal();

  const beatAnalysisMessage = () => {
    const analysis = ctx.beatAnalysis();

    switch (analysis.state) {
      case 'running':
        return 'Analyzing beats with Essentia…';
      case 'complete':
        return `Detected ${analysis.beats.length} beats at ${analysis.bpm.toFixed(1)} BPM`;
      case 'error':
        return `Beat analysis failed: ${analysis.message}`;
    }
  };

  const replaceJSON = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.click();

    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) {
        console.error('no file selected?');
        return;
      }

      const contents = await fileToString(file);
      const data = parseProjectData(contents);

      ctx.timeline.replaceData(data);
    });
  };

  const exportZip = async () => {
    const dump = await ctx.timeline.export();
    const content = await projectToBlob(dump);
    const filename = `${ctx.projectName() || 'Untitled project'}.shmr`;
    downloadFile(filename, content);
  };

  const CommandMenuItem: Component<{
    command: SimpleCommand;
    requireSelected?: boolean;
  }> = (props) => {
    return (
      <MenuItem
        name={nameFor(props.command)}
        keybind={keybindFor(props.command)}
        onClick={() => handleCommand(props.command)}
        disabled={props.requireSelected && ctx.selectedCount() === 0}
      />
    );
  };

  return (
    <div class="flex h-screen flex-col">
      <MenuBar>
        <Menu name="File">
          <MenuItem name="New project" onClick={() => modal.show()} />
          <MenuItem name="Open" onClick={() => openModal.show()} />
          <MenuItem name="Download" onClick={exportZip} />
          <MenuItemSpacer />
          <MenuItem name="Replace JSON" onClick={replaceJSON} />
          <MenuItem name="Remap channels" onClick={() => layoutModal.show()} />
        </Menu>
        <Menu name="Edit">
          <CommandMenuItem command="undo" />
          <CommandMenuItem command="redo" />
          <MenuItemSpacer />
          <MenuItem
            name={
              ctx.beatAnalysis().state === 'running'
                ? 'Analyzing beats…'
                : 'Analyze beats with Essentia'
            }
            onClick={() => void ctx.analyzeBeats()}
            disabled={ctx.loading() || ctx.beatAnalysis().state === 'running'}
          />
          <MenuItemSpacer />
          <CommandMenuItem requireSelected command="invert" />
          <CommandMenuItem requireSelected command="align" />
          <CommandMenuItem requireSelected command="snapToCursor" />
          <CommandMenuItem requireSelected command="equallySpace" />
          <CommandMenuItem requireSelected command="duplicate" />
          <CommandMenuItem requireSelected command="delete" />
          <MenuItemSpacer />
          <CommandMenuItem requireSelected command="dedup" />
          <CommandMenuItem requireSelected command="shiftUp" />
          <CommandMenuItem requireSelected command="shiftDown" />
          <CommandMenuItem requireSelected command="flipVertically" />
        </Menu>
        <LayoutMenu />
        <Menu name="Help">
          <MenuItem name="Show help" onClick={() => setShowHelp(true)} />
        </Menu>
        <SampleProjectButton class="ml-2" />
      </MenuBar>
      <div class="flex flex-col gap-3 p-3">
        <div class="flex w-fit max-w-full flex-wrap items-center gap-2">
          <p class="min-w-0 break-words text-white">{ctx.projectName()}</p>
          {ctx.remoteHost() && (
            <>
              <a
                class="flex min-w-0 items-center gap-1.5 rounded-full bg-zinc-800 px-2 py-0.5 text-xs text-zinc-300"
                href={ctx.remoteHost()}
                target="_blank"
                rel="noopener"
              >
                <span aria-hidden="true" class="h-1.5 w-1.5 shrink-0 rounded-full bg-red-500" />
                <span class="min-w-0 break-words">live at {ctx.remoteHost()}</span>
              </a>
              <span
                role="status"
                class="min-w-0 whitespace-pre-wrap break-words text-xs"
                classList={{
                  'sr-only': ctx.remoteSaveStatus().state === 'unsaved',
                  'text-rose-300': ctx.remoteSaveStatus().state === 'error',
                  'text-zinc-400': ctx.remoteSaveStatus().state !== 'error',
                }}
              >
                {saveStatusText()}
              </span>
            </>
          )}
        </div>
        {ctx.loadError() && (
          <p role="alert" class="text-sm text-rose-300">
            {ctx.loadError()} Create a new show or open the sample to continue.
          </p>
        )}
        <Toolbar />
      </div>
      <TimelineCanvas />
      <div class="border-t border-zinc-400 bg-zinc-800 px-2 py-1 text-sm">
        <p>
          {beatAnalysisMessage() || ctx.prompt() || `${ctx.selectedCount()} keyframes selected`}
        </p>
      </div>
      {showHelp() && <Help onClose={() => setShowHelp(false)} />}
      {ctx.loading() && (
        <div class="fixed inset-0 flex items-center justify-center bg-black/25">
          <p class="text-3xl text-white">LOADING...</p>
        </div>
      )}
      <NewProjectModal>
        <ModalTitle>New project</ModalTitle>
        <NewProjectForm
          onSubmit={async (project) => {
            const blankData = newTracks();
            modal.hide();

            await ctx.loadProject({
              name: project.name,
              // TODO: generate blank projects somewhere else
              data: { version: '3', tracks: blankData },
              audio: project.file,
            });
          }}
        />
      </NewProjectModal>

      <OpenProjectModal>
        <ModalTitle>Open project</ModalTitle>
        <OpenProjectForm
          onSubmit={async (payload) => {
            await ctx.loadProject(payload);
            openModal.hide();
          }}
          onCancel={() => openModal.hide()}
        />
      </OpenProjectModal>

      <LayoutModal>
        <ModalTitle>Remap channels</ModalTitle>
        <RemapChannelsForm onClose={() => layoutModal.hide()} />
      </LayoutModal>
    </div>
  );
}

export default Editor;
