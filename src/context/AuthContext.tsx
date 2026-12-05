import React, { createContext, useContext, useEffect, useState } from 'react';
import { 
  User, 
  onAuthStateChanged, 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword, 
  signOut,
  signInWithPopup,
  updateProfile
} from 'firebase/auth';
import { doc, setDoc, getDoc, onSnapshot } from 'firebase/firestore';
import { auth, googleProvider, db } from '../services/firebase';
import { TeamUserProfile } from '../types';

interface AuthContextType {
  currentUser: User | null;
  userProfile: TeamUserProfile | null;
  loading: boolean;
  isApproved: boolean;
  loginWithEmail: (email: string, pass: string) => Promise<void>;
  registerWithEmail: (email: string, pass: string, displayName?: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  currentUser: null,
  userProfile: null,
  loading: true,
  isApproved: false,
  loginWithEmail: async () => {},
  registerWithEmail: async () => {},
  loginWithGoogle: async () => {},
  logout: async () => {}
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<TeamUserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    let profileUnsub: (() => void) | null = null;

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setCurrentUser(user);
      if (user) {
        // Listen to live user profile from Firestore users collection
        try {
          const userRef = doc(db, 'users', user.uid);
          const snap = await getDoc(userRef);
          
          if (!snap.exists()) {
            // Check if this is the bootstrapped Admin account
            const isAdminBootstrap = (user.email?.toLowerCase().trim() === 'kalliesjn007@gmail.com');
            
            const initialProfile: TeamUserProfile = {
              uid: user.uid,
              email: user.email || '',
              displayName: user.displayName || user.email?.split('@')[0] || (isAdminBootstrap ? 'Administrator' : 'Team Member'),
              role: isAdminBootstrap ? 'admin' : 'sales_executive',
              status: isAdminBootstrap ? 'active' : 'pending',
              createdAt: new Date().toISOString(),
              ...(isAdminBootstrap ? { approvedAt: new Date().toISOString(), approvedBy: 'System Bootstrap' } : {})
            };
            await setDoc(userRef, initialProfile);
            setUserProfile(initialProfile);
          } else {
            const existingData = snap.data() as TeamUserProfile;
            // If the user is kalliesjn007@gmail.com, ensure they are actively Admin
            if (user.email?.toLowerCase().trim() === 'kalliesjn007@gmail.com' && (existingData.role !== 'admin' || existingData.status !== 'active')) {
              const updatedAdminProfile: TeamUserProfile = {
                ...existingData,
                role: 'admin',
                status: 'active',
                approvedAt: existingData.approvedAt || new Date().toISOString(),
                approvedBy: existingData.approvedBy || 'System Bootstrap'
              };
              await setDoc(userRef, updatedAdminProfile, { merge: true });
              setUserProfile(updatedAdminProfile);
            } else {
              setUserProfile(existingData);
            }
          }


          // Setup real-time listener for profile status changes (e.g. approval / disable)
          profileUnsub = onSnapshot(userRef, (docSnap) => {
            if (docSnap.exists()) {
              setUserProfile(docSnap.data() as TeamUserProfile);
            }
          });
        } catch (err) {
          console.warn('Firestore user profile sync warning:', err);
        }
      } else {
        setUserProfile(null);
      }
      setLoading(false);
    });

    return () => {
      unsubscribe();
      if (profileUnsub) profileUnsub();
    };
  }, []);

  const loginWithEmail = async (email: string, pass: string) => {
    await signInWithEmailAndPassword(auth, email, pass);
  };

  const registerWithEmail = async (email: string, pass: string, displayName?: string) => {
    const res = await createUserWithEmailAndPassword(auth, email, pass);
    if (displayName && res.user) {
      await updateProfile(res.user, { displayName });
    }
  };

  const loginWithGoogle = async () => {
    await signInWithPopup(auth, googleProvider);
  };

  const logout = async () => {
    setUserProfile(null);
    await signOut(auth);
  };

  const isApproved = !!currentUser && (
    (currentUser.email?.toLowerCase().trim() === 'kalliesjn007@gmail.com') ||
    (userProfile !== null && userProfile.status === 'active')
  );


  return (
    <AuthContext.Provider value={{ 
      currentUser, 
      userProfile, 
      loading, 
      isApproved, 
      loginWithEmail, 
      registerWithEmail, 
      loginWithGoogle, 
      logout 
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}

