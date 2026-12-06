import {createContext} from 'react';
import type {CompetitiveGame} from './competitive-games';
export const CompetitionContext=createContext<CompetitiveGame>('th09');
