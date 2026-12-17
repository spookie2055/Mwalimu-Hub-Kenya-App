import { BrowserRouter } from 'react-router';
import { ErrorBoundary } from './components/ErrorBoundary';
import { RoleRouter } from './components/RoleRouter';
import { ToastContainer } from './components/ToastContainer';
import { AppUpdateProvider } from './context/AppUpdateContext';
import { AuthProvider } from './context/AuthContext';
import { FirebaseProvider } from './context/FirebaseContext';
import { LowDataProvider } from './context/LowDataContext';
import { SaveStatusProvider } from './context/SaveStatusContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <ThemeProvider>
          {/* [3] Low data use: global Data Saver toggle + session byte counter */}
          <LowDataProvider>
            <ToastProvider>
              <SaveStatusProvider>
                <FirebaseProvider>
                  <AuthProvider>
                    <AppUpdateProvider>
                      <RoleRouter />
                      <ToastContainer />
                    </AppUpdateProvider>
                  </AuthProvider>
                </FirebaseProvider>
              </SaveStatusProvider>
            </ToastProvider>
          </LowDataProvider>
        </ThemeProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
