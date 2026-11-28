'use client';

import { StudioAuthGate, useStudioAuth } from '@/features/shared';
import { DispatchShell, useDispatchData } from '@/features/dispatch';

export default function DispatchReaderPage() {
  const { user, loading, authError, isSubmitting, signIn, signOut } =
    useStudioAuth();

  const dispatch = useDispatchData({ userId: user?.id ?? null });

  if (loading) {
    return <StudioAuthGate loading={true} onSignIn={signIn} />;
  }

  if (!user) {
    return (
      <StudioAuthGate
        loading={false}
        error={authError}
        isSubmitting={isSubmitting}
        onSignIn={signIn}
      />
    );
  }

  return (
    <DispatchShell
      posts={dispatch.posts}
      sources={dispatch.sources}
      candidates={dispatch.candidates}
      loading={dispatch.loading}
      refreshing={dispatch.refreshing}
      syncing={dispatch.syncing}
      clipping={dispatch.clipping}
      loadError={dispatch.loadError}
      onRefresh={dispatch.refresh}
      onSyncFeedsNow={dispatch.syncFeedsNow}
      onClipArticle={dispatch.clipArticle}
      onSignOut={signOut}
      onToggleStar={dispatch.toggleStar}
      onToggleRead={dispatch.toggleRead}
      onMarkManyRead={dispatch.markManyRead}
      onAddSource={dispatch.addSource}
      onUpdateAlertMode={dispatch.updateSourceAlertMode}
      onUpdateSourceType={dispatch.updateSourceType}
      onToggleSourceActive={dispatch.toggleSourceActive}
      onRemoveSource={dispatch.removeSource}
      onPromoteCandidate={dispatch.promoteCandidate}
      onDismissCandidate={dispatch.dismissCandidate}
      onSendToStudioDraft={dispatch.sendToStudioDraft}
    />
  );
}
