import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  XMarkIcon, 
  CommandLineIcon, 
  ComputerDesktopIcon, 
  ServerIcon, 
  ClipboardDocumentIcon,
  CheckIcon
} from '@heroicons/react/24/outline';

// Simple OS Icons (SVGs)
const WindowsIcon = () => (
  <svg viewBox="0 0 24 24" className="w-8 h-8 fill-blue-500"><path d="M0 3.449L9.75 2.1v9.451H0v-8.1zm10.949-1.551L24 0v11.023h-13.051V1.898zm-10.949 9.954H9.75v8.322l-9.75-1.375v-6.947zm10.949 0H24v9.902l-13.051-1.803v-8.099z"/></svg>
);
const LinuxIcon = () => (
    <svg viewBox="0 0 24 24" className="w-8 h-8 fill-yellow-500"><path d="M12 0c-6.627 0-12 5.373-12 12s5.373 12 12 12 12-5.373 12-12-5.373-12-12-12zm0 2c5.514 0 10 4.486 10 10s-4.486 10-10 10-10-4.486-10-10 4.486-10 10-10zm0 2c-1.105 0-2 .895-2 2v2c0 1.105.895 2 2 2s2-.895 2-2v-2c0-1.105-.895-2-2-2zm0 8c-2.209 0-4 1.791-4 4h2c0-1.105.895-2 2-2s2 .895 2 2h2c0-2.209-1.791-4-4-4z"/></svg>
); // Simplification, usually penguin
const AppleIcon = () => (
    <svg viewBox="0 0 384 512" className="w-8 h-8 fill-gray-500"><path d="M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.8 4 273.5q0 39.3 14.4 81.2c12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.9zm-56.6-164.2c27.3-32.4 24.8-61.9 24-72.5-24.1 1.4-52 16.4-67.9 34.9-17.5 19.8-27.8 44.3-25.6 71.9 26.1 2 52.3-11.4 69.5-34.3z"/></svg>
);

import { agentService } from '../services/agent';

export default function DeployAgentModal({ isOpen, onClose }) {
  const [os, setOs] = useState('linux');
  const [serverAddr, setServerAddr] = useState(''); 
  const [group, setGroup] = useState('default');
  const [token, setToken] = useState('');
  const [copied, setCopied] = useState(false);
  const [loadingConfig, setLoadingConfig] = useState(false);

  useEffect(() => {
    if (isOpen) {
        setLoadingConfig(true);
        // Fallback or Initial Guess
        if (typeof window !== 'undefined') {
             const protocol = window.location.protocol;
             const host = window.location.hostname;
             const port = "8000"; 
             setServerAddr(`${protocol}//${host}:${port}`);
        }

        // Fetch authoritative config & NEW TOKEN
        const fetchData = async () => {
             try {
                 const [config, tokenData] = await Promise.all([
                     agentService.getConfig(),
                     agentService.getToken()
                 ]);
                 
                 // Config
                 if (config.server_url && !config.server_url.includes("localhost")) {
                     setServerAddr(config.server_url);
                 }
                 
                 // Token
                 if (tokenData && tokenData.token) {
                     setToken(tokenData.token);
                 }
             } catch (err) {
                 console.error("Failed to fetch deployment data:", err);
             } finally {
                 setLoadingConfig(false);
             }
        };
        
        fetchData();
    }
  }, [isOpen]);

  const generateCommand = () => {
    const base = `${serverAddr}/api/agents/download/script`;
    // Use token if available, otherwise fallback (though UI hides fallback now)
    const authPart = token ? `--token ${token}` : `--tenant [TENANT_ID]`;
    const params = `--setup --server "${serverAddr}" --group "${group}" ${authPart}`;
    
    if (os === 'windows') {
      return `Invoke-WebRequest -Uri "${base}" -OutFile "agent.py"; python agent.py ${params}`;
    } else {
      // Linux/Mac
      return `curl -s "${base}" -o agent.py && python3 agent.py ${params}`;
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(generateCommand());
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <motion.div 
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="bg-white dark:bg-gray-900 rounded-xl shadow-2xl w-full max-w-2xl overflow-hidden border border-gray-200 dark:border-gray-800"
      >
        {/* Header */}
        <div className="flex justify-between items-center p-6 border-b border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-800/50">
          <div>
            <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
                <CommandLineIcon className="w-6 h-6 text-blue-600" />
                Deploy New Agent
            </h2>
            <p className="text-sm text-gray-500 mt-1">Follow the steps below to install and register a new agent.</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-500 dark:hover:text-gray-300">
            <XMarkIcon className="w-6 h-6" />
          </button>
        </div>

        <div className="p-6 space-y-8">
            {/* Step 1: Select OS */}
            <section>
                <div className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-3">1. Select Operating System</div>
                <div className="grid grid-cols-3 gap-4">
                    <OsCard 
                        id="windows" 
                        label="Windows" 
                        Icon={WindowsIcon} 
                        selected={os === 'windows'} 
                        onClick={setOs} 
                    />
                    <OsCard 
                        id="linux" 
                        label="Linux" 
                        Icon={LinuxIcon} 
                        selected={os === 'linux'} 
                        onClick={setOs} 
                    />
                    <OsCard 
                        id="macos" 
                        label="macOS" 
                        Icon={AppleIcon} 
                        selected={os === 'macos'} 
                        onClick={setOs} 
                    />
                </div>
            </section>

            {/* Step 2: Configuration */}
            <section>
                <div className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-3">2. Configure Variables</div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Server Address</label>
                        <div className="relative">
                            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                                <ServerIcon className="h-5 w-5 text-gray-400" />
                            </div>
                            <input 
                                type="text"
                                value={serverAddr}
                                onChange={(e) => setServerAddr(e.target.value)}
                                className="block w-full pl-10 rounded-md border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-white shadow-sm focus:border-blue-500 focus:ring-blue-500 sm:text-sm p-2 bg-gray-50"
                            />
                        </div>
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Registration Token</label>
                        <div className="relative">
                            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                                <span className="text-gray-400 font-bold">#</span>
                            </div>
                            <input 
                                type="text"
                                value={token || "Loading..."}
                                readOnly
                                className="block w-full pl-10 rounded-md border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400 shadow-sm focus:border-blue-500 focus:ring-blue-500 sm:text-sm p-2 bg-gray-100 cursor-not-allowed font-mono text-xs"
                            />
                            {token && (
                                <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
                                    <span className="text-xs text-green-600 bg-green-100 px-2 py-0.5 rounded-full font-medium">Valid for 1h</span>
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
                     <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Agent Group</label>
                         <div className="relative">
                            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                                <ComputerDesktopIcon className="h-5 w-5 text-gray-400" />
                            </div>
                            <input 
                                type="text"
                                value={group}
                                onChange={(e) => setGroup(e.target.value)}
                                className="block w-full pl-10 rounded-md border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-white shadow-sm focus:border-blue-500 focus:ring-blue-500 sm:text-sm p-2 bg-gray-50"
                            />
                        </div>
                    </div>
                </div>
            </section>

            {/* Step 3: Command */}
            <section>
                <div className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-3">3. Run this command</div>
                <div className="relative group">
                    <pre className="bg-gray-900 text-gray-100 p-4 rounded-lg overflow-x-auto text-sm font-mono border border-gray-700">
                        {generateCommand()}
                    </pre>
                    <button 
                        onClick={handleCopy}
                        className="absolute top-2 right-2 p-2 bg-gray-700 hover:bg-gray-600 rounded-md text-white shadow-sm transition-colors"
                        title="Copy to clipboard"
                    >
                        {copied ? <CheckIcon className="w-5 h-5 text-green-400" /> : <ClipboardDocumentIcon className="w-5 h-5" />}
                    </button>
                </div>
                <p className="text-xs text-gray-500 mt-2">
                    {os === 'windows' 
                        ? 'Run this in PowerShell Administrator terminal. Agent will start automatically.' 
                        : 'Run this in your terminal. Requires Python 3 installed. Agent will start automatically.'}
                </p>
            </section>
        </div>
      </motion.div>
    </div>
  );
}

function OsCard({ id, label, Icon, selected, onClick }) {
    return (
        <button
            onClick={() => onClick(id)}
            className={`flex flex-col items-center justify-center p-4 rounded-xl border-2 transition-all ${
                selected 
                ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20' 
                : 'border-gray-200 dark:border-gray-800 hover:border-blue-300 dark:hover:border-blue-700 bg-white dark:bg-gray-800'
            }`}
        >
            <div className="mb-2"><Icon /></div>
            <span className={`font-medium ${selected ? 'text-blue-700 dark:text-blue-300' : 'text-gray-600 dark:text-gray-400'}`}>
                {label}
            </span>
        </button>
    )
}
