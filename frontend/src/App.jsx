import React from 'react';
import { BrowserRouter, Routes, Route, Link, useLocation } from 'react-router-dom';
import { Shield, Home as HomeIcon, Search, Activity, LayoutDashboard } from 'lucide-react';
import Home from './pages/Home';
import Query from './pages/Query';
import DrugProfile from './pages/DrugProfile';
import Dashboard from './pages/Dashboard';

function Navbar() {
  const location = useLocation();
  const path = location.pathname;

  return (
    <nav className="navbar">
      <div className="navbar-inner">
        <Link to="/" className="navbar-brand">
          <div className="navbar-logo">
            <Shield size={20} strokeWidth={2.5} />
          </div>
          <div className="navbar-brand-name">
            Pharmaco<span>RAG</span>
          </div>
        </Link>
        <div className="navbar-links">
          <Link to="/" className={`nav-link ${path === '/' ? 'active' : ''}`}>
            <HomeIcon size={16} />
            <span>Home</span>
          </Link>
          <Link to="/query" className={`nav-link ${path === '/query' ? 'active' : ''}`}>
            <Search size={16} />
            <span>Search</span>
          </Link>
          <Link to="/drug/Metformin" className={`nav-link ${path.startsWith('/drug') ? 'active' : ''}`}>
            <Activity size={16} />
            <span>Profiles</span>
          </Link>
          <Link to="/dashboard" className={`nav-link ${path === '/dashboard' ? 'active' : ''}`}>
            <LayoutDashboard size={16} />
            <span>Dashboard</span>
          </Link>
        </div>
      </div>
    </nav>
  );
}

function App() {
  return (
    <BrowserRouter>
      <Navbar />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/query" element={<Query />} />
        <Route path="/drug/:name" element={<DrugProfile />} />
        <Route path="/dashboard" element={<Dashboard />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
