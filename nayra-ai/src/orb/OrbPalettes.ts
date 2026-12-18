export type OrbMoodId =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'error'
  | 'boot'
  | 'paused'
  | 'wake';

export interface OrbThemeConfig {
  id: OrbMoodId;
  haloInner: string;
  haloMid: string;
  coreHighlight: string;
  coreMid: string;
  coreCrimson: string;
  coreDeep: string;
  pulseColor: string;
  sparkPrimary: string;
  sparkSecondary: string;
  arcSpeed: number;
  ringCount: number;
}

export const ORB_THEME_BY_STATE: Record<string, OrbThemeConfig> = {
  idle: {
    id: 'idle',
    haloInner: 'rgba(255, 59, 92, 0.24)',
    haloMid: 'rgba(255, 190, 204, 0.22)',
    coreHighlight: '#FFFFFF',
    coreMid: '#FFDCE4',
    coreCrimson: '#FF6884',
    coreDeep: '#B81D3A',
    pulseColor: 'rgba(255, 59, 92, 0.34)',
    sparkPrimary: '#FFFFFF',
    sparkSecondary: '#FF4866',
    arcSpeed: 0.75,
    ringCount: 1,
  },
  listening: {
    id: 'listening',
    haloInner: 'rgba(225, 29, 72, 0.34)',
    haloMid: 'rgba(255, 148, 168, 0.28)',
    coreHighlight: '#FFFFFF',
    coreMid: '#FFD0DB',
    coreCrimson: '#FF3B5C',
    coreDeep: '#9F1239',
    pulseColor: 'rgba(225, 29, 72, 0.48)',
    sparkPrimary: '#FFFFFF',
    sparkSecondary: '#FF2D55',
    arcSpeed: 1.65,
    ringCount: 3,
  },
  thinking: {
    id: 'thinking',
    haloInner: 'rgba(244, 63, 94, 0.30)',
    haloMid: 'rgba(255, 204, 214, 0.28)',
    coreHighlight: '#FFFFFF',
    coreMid: '#FFE0E7',
    coreCrimson: '#FB7185',
    coreDeep: '#BE123C',
    pulseColor: 'rgba(251, 113, 133, 0.45)',
    sparkPrimary: '#FFF5F7',
    sparkSecondary: '#F43F5E',
    arcSpeed: 2.3,
    ringCount: 2,
  },
  speaking: {
    id: 'speaking',
    haloInner: 'rgba(255, 59, 92, 0.38)',
    haloMid: 'rgba(255, 174, 190, 0.30)',
    coreHighlight: '#FFFFFF',
    coreMid: '#FFD6DF',
    coreCrimson: '#FF4769',
    coreDeep: '#A81834',
    pulseColor: 'rgba(255, 45, 85, 0.52)',
    sparkPrimary: '#FFFFFF',
    sparkSecondary: '#FF5C7A',
    arcSpeed: 1.9,
    ringCount: 4,
  },
  error: {
    id: 'error',
    haloInner: 'rgba(220, 38, 38, 0.36)',
    haloMid: 'rgba(254, 202, 202, 0.26)',
    coreHighlight: '#FFF5F5',
    coreMid: '#FECACA',
    coreCrimson: '#EF4444',
    coreDeep: '#991B1B',
    pulseColor: 'rgba(239, 68, 68, 0.50)',
    sparkPrimary: '#FFF5F5',
    sparkSecondary: '#DC2626',
    arcSpeed: 1.1,
    ringCount: 2,
  },
};

export function getOrbTheme(stateId: string): OrbThemeConfig {
  return ORB_THEME_BY_STATE[stateId] || ORB_THEME_BY_STATE.idle;
}
