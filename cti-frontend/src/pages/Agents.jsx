// src/pages/Agents.jsx - Modern Redesign
import React, { useEffect, useState } from 'react';
import { useOutletContext, useNavigate, Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  ServerIcon, 
  CpuChipIcon, 
  ClockIcon, 
  CheckCircleIcon, 
  ExclamationCircleIcon,
  SignalIcon,
  SignalSlashIcon,
  PlusIcon,
  ArrowPathIcon,
  XMarkIcon,
  EllipsisVerticalIcon,
  ComputerDesktopIcon,
  CircleStackIcon
} from '@heroicons/react/24/outline';
import { agentService } from '../services/agent';
import DeployAgentModal from '../components/DeployAgentModal';

export default function Agents() {
  const { registerTopBar } = useOutletContext();
  const navigate = useNavigate();
  const [agents, setAgents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isDeployOpen, setIsDeployOpen] = useState(false);
  const [actionMenuOpen, setActionMenuOpen] = useState(null);

  useEffect(() => {
    registerTopBar({
      title: "Agent Management",
      onAdd: null,
      addLabel: null
    });
    fetchAgents();
  }, []);

  const fetchAgents = async () => {
    try {
      setLoading(true);
      const data = await agentService.getAll();
      setAgents(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const getStatusInfo = (status, lastSeen) => {
    if (!lastSeen) {
      return { 
        label: 'Never Connected', 
        color: 'gray',
        dot: 'bg-gray-400'
      };
    }
    
    const diff = new Date() - new Date(lastSeen);
    const isOnline = diff < 5 * 60 * 1000; // 5 minutes

    if (!isOnline) {
      return { 
        label: 'Offline', 
        color: 'gray',
        dot: 'bg-gray-400'
      };
    }
    
    if (status === 'active' || status === 'healthy') {
      return { 
        label: 'Online', 
        color: 'green',
        dot: 'bg-green-500'
      };
    }
    
    if (status === 'degraded') {
      return { 
        label: 'Degraded', 
        color: 'yellow',
        dot: 'bg-yellow-500'
      };
    }
    
    return { 
      label: 'Error', 
      color: 'red',
      dot: 'bg-red-500'
    };
  };

  const stats = {
    total: agents.length,
    online: agents.filter(a => {
      const diff = new Date() - new Date(a.last_seen);
      return diff < 5 * 60 * 1000;
    }).length,
    offline: agents.filter(a => {
      if (!a.last_seen) return true;
      const diff = new Date() - new Date(a.last_seen);
      return diff >= 5 * 60 * 1000;
    }).length
  };

  const handleRefreshInventory = async (agent, e) => {
    e?.stopPropagation();
    try {
      await agentService.sendCommand(agent.id, 'refresh_inventory');
      alert(`✓ Refresh command sent to ${agent.hostname}!`);
    } catch (err) {
      alert(`✗ Failed: ${err.message}`);
    }
    setActionMenuOpen(null);
  };

  const handleRestartAgent = async (agent, e) => {
    e?.stopPropagation();
    if (!confirm(`Restart agent "${agent.hostname}"?\n\nThe agent will reconnect automatically.`)) {
      setActionMenuOpen(null);
      return;
    }
    
    try {
      await agentService.sendCommand(agent.id, 'restart');
      alert(`✓ Restart command sent to ${agent.hostname}!`);
    } catch (err) {
      alert(`✗ Failed: ${err.message}`);
    }
    setActionMenuOpen(null);
  };

  const handleDeleteAgent = async (agent, e) => {
    e?.stopPropagation();
    if (!confirm(`⚠️ Delete agent "${agent.hostname}"?\n\nThis will permanently remove:\n- Agent record\n- All heartbeats\n- All inventory data\n- All queued commands\n\nThis action CANNOT be undone!`)) {
      setActionMenuOpen(null);
      return;
    }
    
    try {
      await agentService.delete(agent.id);
      alert(`✓ Agent "${agent.hostname}" deleted successfully!`);
      fetchAgents();
    } catch (err) {
      alert(`✗ Failed: ${err.message}`);
    }
    setActionMenuOpen(null);
  };

  return (
    <div className="space-y-6">
      {/* Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <StatCard 
          label="Total Agents" 
          value={stats.total} 
          icon={<ServerIcon className="w-7 h-7" />}
          color="blue"
        />
        <StatCard 
          label="Online" 
          value={stats.online} 
          icon={<SignalIcon className="w-7 h-7" />}
          color="green"
        />
        <StatCard 
          label="Offline" 
          value={stats.offline} 
          icon={<SignalSlashIcon className="w-7 h-7" />}
          color="gray"
        />
      </div>

      {/* Agents Table */}
      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-800 overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-800 flex justify-between items-center">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
            Registered Agents
          </h3>
          <button 
            onClick={fetchAgents}
            className="flex items-center gap-2 px-3 py-1.5 text-sm text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg transition-colors"
          >
            <ArrowPathIcon className="w-4 h-4" />
            Refresh
          </button>
        </div>

        {/* Table */}
        {loading ? (
          <div className="p-12 text-center">
            <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
            <p className="mt-4 text-gray-500">Loading agents...</p>
          </div>
        ) : error ? (
          <div className="p-12 text-center">
            <ExclamationCircleIcon className="w-12 h-12 text-red-500 mx-auto mb-4" />
            <p className="text-red-600">Error: {error}</p>
          </div>
        ) : agents.length === 0 ? (
          <div className="p-12 text-center">
            <ServerIcon className="w-16 h-16 text-gray-300 dark:text-gray-700 mx-auto mb-4" />
            <h4 className="text-lg font-medium text-gray-900 dark:text-gray-100 mb-2">No agents registered</h4>
            <p className="text-gray-500 mb-6">Deploy your first agent to get started monitoring your infrastructure.</p>
            <button 
              onClick={() => setIsDeployOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
            >
              <PlusIcon className="w-5 h-5" />
              Deploy Agent
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50 dark:bg-gray-800/50">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                    Agent
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                    Platform
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                    Status
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                    Last Seen
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                    Version
                  </th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 dark:divide-gray-800">
                {agents.map((agent) => (
                  <AgentRow 
                    key={agent.agent_id} 
                    agent={agent} 
                    getStatusInfo={getStatusInfo}
                    onRefresh={handleRefreshInventory}
                    onRestart={handleRestartAgent}
                    onDelete={handleDeleteAgent}
                    actionMenuOpen={actionMenuOpen}
                    setActionMenuOpen={setActionMenuOpen}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Floating Action Button */}
      <motion.button
        onClick={() => setIsDeployOpen(true)}
        className="fixed bottom-8 right-8 p-4 bg-gradient-to-r from-blue-600 to-blue-700 text-white rounded-full shadow-lg hover:shadow-xl transition-all duration-200 group z-30"
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.95 }}
        initial={{ scale: 0 }}
        animate={{ scale: 1 }}
      >
        <PlusIcon className="w-6 h-6" />
        <span className="absolute right-full mr-3 top-1/2 -translate-y-1/2 px-3 py-1.5 bg-gray-900 text-white text-sm rounded-lg opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
          Deploy New Agent
        </span>
      </motion.button>

      {/* Deploy Modal */}
      <AnimatePresence>
        {isDeployOpen && (
          <DeployAgentModal 
            isOpen={isDeployOpen}
            onClose={() => setIsDeployOpen(false)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

function AgentRow({ agent, getStatusInfo, onRefresh, onRestart, onDelete, actionMenuOpen, setActionMenuOpen }) {
  const navigate = useNavigate();
  const statusInfo = getStatusInfo(agent.status, agent.last_seen);
  const lastSeen = agent.last_seen ? new Date(agent.last_seen).toLocaleString() : 'Never';
  const isMenuOpen = actionMenuOpen === agent.id;

  return (
    <motion.tr 
      className="hover:bg-gray-50 dark:hover:bg-gray-800/50 cursor-pointer transition-colors"
      onClick={() => navigate(`/agents/${agent.id}`)}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
    >
      {/* Agent Info */}
      <td className="px-6 py-4 whitespace-nowrap">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-blue-50 dark:bg-blue-900/20 rounded-lg">
            <ComputerDesktopIcon className="w-5 h-5 text-blue-600 dark:text-blue-400" />
          </div>
          <div>
            <div className="font-medium text-gray-900 dark:text-gray-100">
              {agent.hostname}
            </div>
            <div className="text-sm text-gray-500">
              {agent.ip_address}
            </div>
          </div>
        </div>
      </td>

      {/* Platform */}
      <td className="px-6 py-4 whitespace-nowrap">
        <div className="flex items-center gap-2 text-sm">
          <CpuChipIcon className="w-4 h-4 text-gray-400" />
          <span className="text-gray-900 dark:text-gray-100">{agent.platform}</span>
        </div>
        <div className="text-xs text-gray-500 mt-0.5">
          {agent.os_type} {agent.os_version}
        </div>
      </td>

      {/* Status */}
      <td className="px-6 py-4 whitespace-nowrap">
        <div className="flex items-center gap-2">
          <span className={`flex h-2 w-2 rounded-full ${statusInfo.dot}`}>
            <span className={`animate-ping absolute h-2 w-2 rounded-full ${statusInfo.dot} opacity-75`}></span>
          </span>
          <span className={`text-sm font-medium ${
            statusInfo.color === 'green' ? 'text-green-600 dark:text-green-400' :
            statusInfo.color === 'yellow' ? 'text-yellow-600 dark:text-yellow-400' :
            statusInfo.color === 'red' ? 'text-red-600 dark:text-red-400' :
            'text-gray-600 dark:text-gray-400'
          }`}>
            {statusInfo.label}
          </span>
        </div>
      </td>

      {/* Last Seen */}
      <td className="px-6 py-4 whitespace-nowrap">
        <div className="flex items-center gap-1.5 text-sm text-gray-500">
          <ClockIcon className="w-4 h-4" />
          {lastSeen}
        </div>
      </td>

      {/* Version */}
      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
        v{agent.agent_version}
      </td>

      {/* Actions */}
      <td className="px-6 py-4 whitespace-nowrap text-right text-sm relative">
        <button
          onClick={(e) => {
            e.stopPropagation();
            setActionMenuOpen(isMenuOpen ? null : agent.id);
          }}
          className="p-2 hover:bg-gray-200 dark:hover:bg-gray-700 rounded-lg transition-colors"
        >
          <EllipsisVerticalIcon className="w-5 h-5 text-gray-500" />
        </button>

        <AnimatePresence>
          {isMenuOpen && (
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: -10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: -10 }}
              className="absolute right-0 mt-2 w-56 bg-white dark:bg-gray-800 rounded-lg shadow-xl border border-gray-200 dark:border-gray-700 z-50 overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                onClick={(e) => onRefresh(agent, e)}
                className="w-full text-left px-4 py-3 text-sm text-gray-700 dark:text-gray-300 hover:bg-blue-50 dark:hover:bg-blue-900/20 flex items-center gap-3 transition-colors"
              >
                <ArrowPathIcon className="w-4 h-4" />
                Refresh Inventory
              </button>
              <button
                onClick={(e) => onRestart(agent, e)}
                className="w-full text-left px-4 py-3 text-sm text-gray-700 dark:text-gray-300 hover:bg-yellow-50 dark:hover:bg-yellow-900/20 flex items-center gap-3 transition-colors border-t border-gray-100 dark:border-gray-700"
              >
                <ArrowPathIcon className="w-4 h-4" />
                Restart Agent
              </button>
              <button
                onClick={(e) => onDelete(agent, e)}
                className="w-full text-left px-4 py-3 text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 flex items-center gap-3 transition-colors border-t border-gray-100 dark:border-gray-700"
              >
                <XMarkIcon className="w-4 h-4" />
                Delete Agent
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </td>
    </motion.tr>
  );
}

function StatCard({ label, value, icon, color }) {
  const colors = {
    blue: {
      bg: "bg-blue-50 dark:bg-blue-900/20",
      text: "text-blue-600 dark:text-blue-400",
      border: "border-blue-200 dark:border-blue-800"
    },
    green: {
      bg: "bg-green-50 dark:bg-green-900/20",
      text: "text-green-600 dark:text-green-400",
      border: "border-green-200 dark:border-green-800"
    },
    gray: {
      bg: "bg-gray-50 dark:bg-gray-800",
      text: "text-gray-600 dark:text-gray-400",
      border: "border-gray-200 dark:border-gray-700"
    },
  };

  const colorClasses = colors[color] || colors.gray;

  return (
    <motion.div 
      className={`bg-white dark:bg-gray-900 p-6 rounded-xl border ${colorClasses.border} shadow-sm`}
      whileHover={{ y: -2 }}
      transition={{ duration: 0.2 }}
    >
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-gray-500 dark:text-gray-400 mb-1">
            {label}
          </p>
          <p className="text-3xl font-bold text-gray-900 dark:text-gray-100">
            {value}
          </p>
        </div>
        <div className={`p-4 rounded-xl ${colorClasses.bg}`}>
          <div className={colorClasses.text}>
            {icon}
          </div>
        </div>
      </div>
    </motion.div>
  );
}
