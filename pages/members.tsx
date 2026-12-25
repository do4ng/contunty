import { useEffect, useMemo, useState } from 'react';
import { Head, Link } from 'sendary/components';
import { AppShell } from '../src/components/AppShell';
import { RequireAuth, useAuth } from '../src/lib/auth';
import { deleteMember, listMembers, updateMember } from '../src/lib/api';
import { formatUpdatedAt } from '../src/lib/template';
import type { Member, MemberRole, MemberStatus } from '../src/types/database';

function MembersListSkeleton() {
  return (
    <div className="members-group" style={{ marginTop: 0 }} aria-busy="true" aria-label="Loading members">
      <div className="ghost-block" style={{ width: 140, height: 12, marginBottom: 12 }} />
      <div className="members-list">
        {[46, 58, 40].map((w, i) => (
          <div key={i} className="member-row">
            <div className="member-row-info" style={{ flex: 1 }}>
              <div className="ghost-block" style={{ width: `${w}%`, height: 15 }} />
              <div className="ghost-block" style={{ width: 120, height: 11, marginTop: 7 }} />
            </div>
            <div className="member-row-actions">
              <span className="ghost-block" style={{ width: 108, height: 28 }} />
              <span className="ghost-block" style={{ width: 64, height: 28 }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function MembersSkeleton() {
  return (
    <AppShell>
      <div className="page-header">
        <div>
          <h1 className="page-title">Members</h1>
          <p className="page-subtitle">
            Organization-wide access and signup approvals across all projects.
          </p>
        </div>
      </div>
      <MembersListSkeleton />
    </AppShell>
  );
}

function MembersContent() {
  const { user, isAdmin, loading: authLoading } = useAuth();
  const [members, setMembers] = useState<Member[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadMembersList() {
    if (!isAdmin) return;
    setLoading(true);
    setError(null);
    try {
      const rows = await listMembers();
      setMembers(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load members.');
    } finally {
      setLoaded(true);
      setLoading(false);
    }
  }

  useEffect(() => {
    if (isAdmin) {
      void loadMembersList();
    }
  }, [isAdmin]);

  const pendingMembers = useMemo(
    () => members.filter((m) => m.status === 'pending'),
    [members],
  );
  const approvedMembers = useMemo(
    () => members.filter((m) => m.status === 'approved'),
    [members],
  );
  const rejectedMembers = useMemo(
    () => members.filter((m) => m.status === 'rejected'),
    [members],
  );
  const approvedAdminCount = useMemo(
    () => approvedMembers.filter((m) => m.role === 'admin').length,
    [approvedMembers],
  );

  async function handleUpdateMember(
    userId: string,
    patch: { status?: MemberStatus; role?: MemberRole },
  ) {
    setBusyId(userId);
    setError(null);
    try {
      const updated = await updateMember(userId, patch);
      setMembers((prev) => prev.map((m) => (m.user_id === userId ? updated : m)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update member.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteMember(userId: string) {
    setBusyId(userId);
    setError(null);
    try {
      await deleteMember(userId);
      setMembers((prev) => prev.filter((m) => m.user_id !== userId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove member.');
    } finally {
      setBusyId(null);
    }
  }

  const listLoading = authLoading || (isAdmin && !loaded && !error);

  return (
    <>
      <Head>
        <title>Members - contunty</title>
      </Head>
      <AppShell>
        <div className="page-header">
          <div>
            <h1 className="page-title">Members</h1>
            <p className="page-subtitle">
              Organization-wide access and signup approvals across all projects.
            </p>
          </div>
          {isAdmin && (
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => void loadMembersList()}
              disabled={loading}
            >
              <i className="ri-refresh-line icon icon--sm" aria-hidden="true" />
              <span>{loading ? 'Refreshing…' : 'Refresh'}</span>
            </button>
          )}
        </div>

        {listLoading ? (
          <MembersListSkeleton />
        ) : !isAdmin ? (
          <div className="empty-state">
            <p>Member management is restricted to organization admins.</p>
            <Link href="/" className="btn">
              Back to projects
            </Link>
          </div>
        ) : (
          <div className="settings-stack">
            {error && (
              <div className="notice notice--error" role="alert">
                {error}
              </div>
            )}

            <section className="settings-section" style={{ borderBottom: 'none', paddingBottom: 0 }}>
              <div className="members-group" style={{ marginTop: 0 }}>
                <h2 className="members-group-title">
                  Pending requests ({pendingMembers.length})
                </h2>
                {pendingMembers.length === 0 ? (
                  <div className="notice">No pending signup requests.</div>
                ) : (
                  <div className="members-list">
                    {pendingMembers.map((member) => {
                      const busy = busyId === member.user_id;
                      return (
                        <div key={member.user_id} className="member-row">
                          <div className="member-row-info">
                            <div className="member-row-email">{member.email}</div>
                            <div className="member-row-meta">
                              Requested {formatUpdatedAt(member.created_at)}
                            </div>
                          </div>
                          <div className="member-row-actions">
                            <button
                              type="button"
                              className="btn btn--primary btn--sm"
                              disabled={busy}
                              onClick={() =>
                                void handleUpdateMember(member.user_id, { status: 'approved' })
                              }
                            >
                              <i className="ri-check-line icon icon--sm" aria-hidden="true" />
                              <span>Approve</span>
                            </button>
                            <button
                              type="button"
                              className="btn btn--danger btn--sm"
                              disabled={busy}
                              onClick={() =>
                                void handleUpdateMember(member.user_id, { status: 'rejected' })
                              }
                            >
                              <i className="ri-close-line icon icon--sm" aria-hidden="true" />
                              <span>Reject</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="members-group">
                <h2 className="members-group-title">
                  Approved members ({approvedMembers.length})
                </h2>
                <div className="members-list">
                  {approvedMembers.map((member) => {
                    const isSelf = member.user_id === user?.id;
                    const isLastAdmin = member.role === 'admin' && approvedAdminCount <= 1;
                    const busy = busyId === member.user_id;
                    return (
                      <div key={member.user_id} className="member-row">
                        <div className="member-row-info">
                          <div className="member-row-email">
                            <span>{member.email}</span>
                            {isSelf && <span className="member-tag">you</span>}
                          </div>
                          <div className="member-row-meta">
                            Joined {formatUpdatedAt(member.created_at)}
                          </div>
                        </div>
                        <div className="member-row-actions">
                          <div
                            className="segmented"
                            role="radiogroup"
                            aria-label={`Role for ${member.email}`}
                          >
                            {(['member', 'admin'] as MemberRole[]).map((role) => (
                              <button
                                key={role}
                                type="button"
                                role="radio"
                                aria-checked={member.role === role}
                                className={`segmented-btn${
                                  member.role === role ? ' segmented-btn--active' : ''
                                }`}
                                disabled={busy || (isLastAdmin && role !== 'admin')}
                                onClick={() => void handleUpdateMember(member.user_id, { role })}
                              >
                                {role === 'admin' ? 'Admin' : 'Member'}
                              </button>
                            ))}
                          </div>
                          {!isSelf && (
                            <button
                              type="button"
                              className="btn btn--danger btn--sm"
                              disabled={busy || isLastAdmin}
                              onClick={() =>
                                void handleUpdateMember(member.user_id, { status: 'rejected' })
                              }
                              title="Revoke access"
                            >
                              Revoke
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {rejectedMembers.length > 0 && (
                <div className="members-group">
                  <h2 className="members-group-title">
                    Declined / revoked ({rejectedMembers.length})
                  </h2>
                  <div className="members-list">
                    {rejectedMembers.map((member) => {
                      const busy = busyId === member.user_id;
                      return (
                        <div key={member.user_id} className="member-row">
                          <div className="member-row-info">
                            <div className="member-row-email">{member.email}</div>
                            <div className="member-row-meta">
                              Updated {formatUpdatedAt(member.updated_at)}
                            </div>
                          </div>
                          <div className="member-row-actions">
                            <button
                              type="button"
                              className="btn btn--sm"
                              disabled={busy}
                              onClick={() =>
                                void handleUpdateMember(member.user_id, { status: 'approved' })
                              }
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              className="btn btn--danger btn--sm"
                              disabled={busy}
                              onClick={() => void handleDeleteMember(member.user_id)}
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          </div>
        )}
      </AppShell>
    </>
  );
}

export default function MembersPage() {
  return (
    <RequireAuth fallback={<MembersSkeleton />}>
      <MembersContent />
    </RequireAuth>
  );
}
