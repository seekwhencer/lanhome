import { useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import TopNav from './components/TopNav.jsx';
import PickerScreen from './components/PickerScreen.jsx';
import HomePage from './pages/HomePage.jsx';
import SettingsPage from './pages/SettingsPage.jsx';
import ProfilePage from './pages/ProfilePage.jsx';
import { getSelection, subscribeSelection } from './services/selection.js';

export default function App() {
  const [selection, setSelection] = useState(() => getSelection());
  const [editMode, setEditMode] = useState(false);
  const location = useLocation();

  useEffect(() => subscribeSelection(() => setSelection(getSelection())), []);

  const authed = !!selection;
  const onPicker = location.pathname === '/picker';

  return (
    <>
      {authed && !onPicker && (
        <TopNav
          editMode={editMode}
          onToggleEdit={() => setEditMode((value) => !value)}
        />
      )}
      <Routes>
        <Route path="/picker" element={<PickerScreen />} />
        <Route
          path="/home"
          element={authed ? <HomePage editMode={editMode} /> : <Navigate to="/picker" replace />}
        />
        <Route
          path="/settings"
          element={authed ? <SettingsPage /> : <Navigate to="/picker" replace />}
        />
        <Route
          path="/profile"
          element={authed ? <ProfilePage /> : <Navigate to="/picker" replace />}
        />
        <Route path="/" element={<Navigate to="/home" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}
