import React, { useState, useEffect } from 'react';
import { 
  Users, 
  ShieldCheck, 
  UserCheck, 
  UserX, 
  Clock, 
  Check, 
  Search, 
  RefreshCw, 
  Shield, 
  Mail 
} from 'lucide-react';
import { supabase } from '../services/supabase';
import { TeamUserProfile } from '../types';
import { useAuth, mapRowToTeamUserProfile } from '../context/AuthContext';

export const UserManagement: React.FC = () => {
  const { currentUser, userProfile } = useAuth();
  const [users, setUsers] = useState<TeamUserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterRole, setFilterRole] = useState<'ALL' | 'admin' | 'sales_executive' | 'manager'>('ALL');
  const [filterStatus, setFilterStatus] = useState<'ALL' | 'active' | 'pending' | 'disabled'>('ALL');
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;

    const loadUsers = async () => {
      try {
        const { data, error } = await supabase
          .from('team_users')
          .select('*');
        if (error) throw error;

        const list = (data || []).map(mapRowToTeamUserProfile);
        list.sort((a, b) => {
          if (a.status === 'pending' && b.status !== 'pending') return -1;
          if (a.status !== 'pending' && b.status === 'pending') return 1;
          return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
        });
        if (mounted) {
          setUsers(list);
          setLoading(false);
        }
      } catch (err) {
        console.error('Failed to load users:', err);
        if (mounted) setLoading(false);
      }
    };

    loadUsers();

    const channel = supabase
      .channel('team_users_management')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'team_users' },
        () => {
          loadUsers();
        }
      )
      .subscribe();

    return () => {
      mounted = false;
      supabase.removeChannel(channel).catch(() => {});
    };
  }, []);

  const handleUpdateStatus = async (targetUser: TeamUserProfile, newStatus: 'active' | 'disabled' | 'pending') => {
    if (targetUser.email === 'kalliesjn007@gmail.com' && newStatus !== 'active') {
      alert('The root Administrator account cannot be disabled.');
      return;
    }

    setActionLoadingId(targetUser.uid);
    try {
      const approvedAt = newStatus === 'active' ? new Date().toISOString() : targetUser.approvedAt || null;
      const approvedBy =
        newStatus === 'active'
          ? currentUser?.displayName || currentUser?.email || 'Admin'
          : targetUser.approvedBy || null;

      const { error } = await supabase
        .from('team_users')
        .update({
          status: newStatus,
          approved_at: approvedAt,
          approved_by: approvedBy
        })
        .eq('uid', targetUser.uid);

      if (error) throw error;

      setUsers((prev) =>
        prev.map((u) =>
          u.uid === targetUser.uid
            ? {
                ...u,
                status: newStatus,
                approvedAt: approvedAt || undefined,
                approvedBy: approvedBy || undefined
              }
            : u
        )
      );
      setStatusMessage(`User ${targetUser.email} status updated to ${newStatus.toUpperCase()}`);
      setTimeout(() => setStatusMessage(null), 3000);
    } catch (err: any) {
      console.error('Failed to update user status:', err);
      alert(`Error updating user status: ${err.message}`);
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleUpdateRole = async (targetUser: TeamUserProfile, newRole: 'admin' | 'sales_executive' | 'manager') => {
    if (targetUser.email === 'kalliesjn007@gmail.com' && newRole !== 'admin') {
      alert('The root Administrator account role cannot be changed.');
      return;
    }

    setActionLoadingId(targetUser.uid);
    try {
      const { error } = await supabase
        .from('team_users')
        .update({ role: newRole })
        .eq('uid', targetUser.uid);

      if (error) throw error;

      setUsers((prev) =>
        prev.map((u) => (u.uid === targetUser.uid ? { ...u, role: newRole } : u))
      );
      setStatusMessage(`User ${targetUser.email} role updated to ${newRole.replace('_', ' ').toUpperCase()}`);
      setTimeout(() => setStatusMessage(null), 3000);
    } catch (err: any) {
      console.error('Failed to update user role:', err);
      alert(`Error updating user role: ${err.message}`);
    } finally {
      setActionLoadingId(null);
    }
  };

  const filteredUsers = users.filter((u) => {
    const matchesSearch = 
      !searchTerm.trim() ||
      (u.displayName && u.displayName.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (u.email && u.email.toLowerCase().includes(searchTerm.toLowerCase()));

    const matchesRole = filterRole === 'ALL' || u.role === filterRole;
    const matchesStatus = filterStatus === 'ALL' || u.status === filterStatus;

    return matchesSearch && matchesRole && matchesStatus;
  });

  const pendingCount = users.filter((u) => u.status === 'pending').length;
  const activeCount = users.filter((u) => u.status === 'active').length;

  return (
    <div className="bg-white rounded-xl border border-[#E7E5E2] shadow-[0_1px_3px_rgba(0,0,0,0.03)] p-5 sm:p-6 space-y-6">
      
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E7E5E2]">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-serif font-bold text-[#1C1B1A] flex items-center gap-2">
              <Users className="w-4 h-4 text-[#1E3A5F]" />
              <span>Team & User Access Management</span>
            </h2>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-medium bg-[#EBF1F7] text-[#1E3A5F] border border-[#D5E2EE]">
              <ShieldCheck className="w-3.5 h-3.5 text-[#1E3A5F]" /> Admin Controlled
            </span>
          </div>
          <p className="text-xs text-[#6B6864] mt-0.5">
            Approve new team signups, manage roles (Admin / Sales Executive / Manager), and control access to showroom dealer pricing.
          </p>
        </div>

        {/* Status Metrics */}
        <div className="flex items-center gap-2">
          {pendingCount > 0 && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-mono font-semibold bg-[#FDF6E9] text-[#8C6225] border border-[#F2DCB3]">
              <Clock className="w-3.5 h-3.5 text-[#B8863B]" />
              <span>{pendingCount} Pending Approval</span>
            </span>
          )}
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-mono font-semibold bg-[#EAF3ED] text-[#2E5E42] border border-[#CBE2D4]">
            <UserCheck className="w-3.5 h-3.5 text-[#3F7D58]" />
            <span>{activeCount} Active Members</span>
          </span>
        </div>
      </div>

      {statusMessage && (
        <div className="p-3 bg-[#EAF3ED] border border-[#CBE2D4] text-[#2E5E42] text-xs font-medium rounded-lg flex items-center gap-2">
          <Check className="w-4 h-4 text-[#3F7D58]" />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Filter / Search Bar */}
      <div className="flex flex-col sm:flex-row gap-3 items-center justify-between">
        <div className="relative w-full sm:w-72">
          <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[#9A9792]" />
          <input
            type="text"
            placeholder="Search by name or email..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-8.5 pr-3 py-1.5 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs font-medium text-[#1C1B1A] placeholder-[#9A9792] focus:bg-white focus:outline-none focus:border-[#1E3A5F]"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value as any)}
            className="h-8 px-2.5 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs font-medium text-[#1C1B1A] focus:bg-white focus:outline-none focus:border-[#1E3A5F] cursor-pointer"
          >
            <option value="ALL">All Statuses</option>
            <option value="pending">Pending Only ({pendingCount})</option>
            <option value="active">Active Members</option>
            <option value="disabled">Disabled</option>
          </select>

          <select
            value={filterRole}
            onChange={(e) => setFilterRole(e.target.value as any)}
            className="h-8 px-2.5 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs font-medium text-[#1C1B1A] focus:bg-white focus:outline-none focus:border-[#1E3A5F] cursor-pointer"
          >
            <option value="ALL">All Roles</option>
            <option value="admin">Admins</option>
            <option value="sales_executive">Sales Executives</option>
            <option value="manager">Managers</option>
          </select>
        </div>
      </div>

      {/* User Table */}
      {loading ? (
        <div className="py-12 text-center text-[#6B6864] flex flex-col items-center justify-center space-y-2">
          <RefreshCw className="w-5 h-5 animate-spin text-[#1E3A5F]" />
          <span className="text-xs font-medium">Loading team directory...</span>
        </div>
      ) : filteredUsers.length === 0 ? (
        <div className="py-10 text-center bg-[#FAFAF9] rounded-xl border border-[#E7E5E2] text-[#6B6864] text-xs">
          No team members found matching your search filters.
        </div>
      ) : (
        <div className="overflow-x-auto border border-[#E7E5E2] rounded-xl">
          <table className="w-full text-left text-xs text-[#1C1B1A]">
            <thead className="bg-[#FAFAF9] text-[#6B6864] font-semibold border-b border-[#E7E5E2] text-[11px]">
              <tr>
                <th className="px-4 py-2.5">Team Member</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Role</th>
                <th className="px-4 py-2.5">Registered Date</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7E5E2]">
              {filteredUsers.map((u) => {
                const isRootAdmin = u.email?.toLowerCase().trim() === 'kalliesjn007@gmail.com';
                const isActionLoading = actionLoadingId === u.uid;

                return (
                  <tr key={u.uid} className={`hover:bg-[#FAFAF9] transition-colors ${u.status === 'pending' ? 'bg-[#FDF6E9]/30' : ''}`}>
                    
                    {/* User Info */}
                    <td className="px-4 py-3">
                      <div className="flex items-center space-x-3">
                        <div className={`w-7 h-7 rounded-lg flex items-center justify-center font-mono font-bold text-xs ${
                          isRootAdmin 
                            ? 'bg-[#1E3A5F] text-white shadow-xs' 
                            : u.status === 'active' 
                            ? 'bg-[#EAF3ED] text-[#2E5E42]' 
                            : 'bg-[#FAFAF9] text-[#6B6864] border border-[#E7E5E2]'
                        }`}>
                          {u.displayName ? u.displayName.charAt(0).toUpperCase() : u.email.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <div className="font-semibold text-[#1C1B1A] flex items-center gap-1.5">
                            <span>{u.displayName || 'Team Member'}</span>
                            {isRootAdmin && (
                              <span className="px-1.5 py-0.2 text-[9px] font-mono font-semibold bg-[#EBF1F7] text-[#1E3A5F] rounded border border-[#D5E2EE]">
                                Root Admin
                              </span>
                            )}
                          </div>
                          <div className="text-[#6B6864] text-[11px] flex items-center gap-1">
                            <Mail className="w-3 h-3 text-[#9A9792]" />
                            <span>{u.email}</span>
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Status Badge */}
                    <td className="px-4 py-3">
                      {u.status === 'active' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-[#EAF3ED] text-[#2E5E42] border border-[#CBE2D4]">
                          <Check className="w-3 h-3 text-[#3F7D58]" /> Active
                        </span>
                      ) : u.status === 'pending' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-[#FDF6E9] text-[#8C6225] border border-[#F2DCB3]">
                          <Clock className="w-3 h-3 text-[#B8863B]" /> Pending Approval
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-[#FDF3F2] text-[#A8443A] border border-[#F2D6D3]">
                          <UserX className="w-3 h-3 text-[#A8443A]" /> Disabled
                        </span>
                      )}
                    </td>

                    {/* Role Selector */}
                    <td className="px-4 py-3">
                      {isRootAdmin ? (
                        <span className="font-semibold text-[#1C1B1A] flex items-center gap-1">
                          <Shield className="w-3.5 h-3.5 text-[#1E3A5F]" /> Administrator
                        </span>
                      ) : (
                        <select
                          disabled={isActionLoading}
                          value={u.role}
                          onChange={(e) => handleUpdateRole(u, e.target.value as any)}
                          className="h-7 px-2 bg-white border border-[#E7E5E2] rounded-md text-xs font-medium text-[#1C1B1A] focus:outline-none focus:border-[#1E3A5F] cursor-pointer disabled:opacity-50"
                        >
                          <option value="sales_executive">Sales Executive</option>
                          <option value="manager">Manager</option>
                          <option value="admin">Admin</option>
                        </select>
                      )}
                    </td>

                    {/* Registered Date */}
                    <td className="px-4 py-3 text-[#6B6864] font-mono text-[11px]">
                      {u.createdAt ? new Date(u.createdAt).toLocaleDateString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric'
                      }) : '—'}
                    </td>

                    {/* Action Buttons */}
                    <td className="px-4 py-3 text-right">
                      {isRootAdmin ? (
                        <span className="text-[11px] font-mono text-[#9A9792]">Protected</span>
                      ) : (
                        <div className="flex items-center justify-end space-x-1.5">
                          {u.status !== 'active' && (
                            <button
                              disabled={isActionLoading}
                              onClick={() => handleUpdateStatus(u, 'active')}
                              className="h-7 px-2.5 bg-[#3F7D58] hover:bg-[#346849] text-white font-medium rounded-lg text-[11px] transition-all flex items-center gap-1 shadow-xs disabled:opacity-50 cursor-pointer"
                              title="Approve and grant access to Quotation Builder"
                            >
                              <Check className="w-3 h-3" />
                              <span>Approve</span>
                            </button>
                          )}

                          {u.status === 'active' && (
                            <button
                              disabled={isActionLoading}
                              onClick={() => handleUpdateStatus(u, 'disabled')}
                              className="h-7 px-2.5 bg-white hover:bg-[#FDF3F2] text-[#A8443A] border border-[#E7E5E2] hover:border-[#F2D6D3] font-medium rounded-lg text-[11px] transition-all flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                              title="Disable account access"
                            >
                              <UserX className="w-3 h-3" />
                              <span>Disable</span>
                            </button>
                          )}
                        </div>
                      )}
                    </td>

                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Info Card */}
      <div className="p-4 rounded-xl bg-[#FAFAF9] border border-[#E7E5E2] text-xs text-[#6B6864] space-y-1">
        <p className="font-semibold text-[#1C1B1A] flex items-center gap-1">
          <ShieldCheck className="w-4 h-4 text-[#1E3A5F]" />
          <span>Security Policy & Approval Protocol</span>
        </p>
        <p className="leading-relaxed">
          • All new team members registering with email or Google remain in <strong>Pending</strong> state until an Administrator clicks <strong>Approve</strong>.
        </p>
        <p className="leading-relaxed">
          • Pending users cannot view product MRP, wholesale Dealer Costs (DP), customer quotations, or export PDF proposals.
        </p>
      </div>

    </div>
  );
};
