import React from 'react';
import { WAVE_HEIGHT, WAVE_STEP, WaveBar } from './SoundWave';
import { useTranslation } from '../contexts/LanguageContext';

// The home page's opening picture: sound becomes a transcript, the transcript
// a note, a mind map and linked tasks, joined by one line that light runs along.
// Everything moves in CSS (index.css, .signal-*), and stands still for
// someone who asked for less motion.

const SOUND = [2, 5, 3, 7, 10, 6, 3, 8, 5, 2, 1, 4, 9, 7, 4, 10, 8, 5, 2, 6, 9, 5, 3, 7, 4, 2, 5, 8, 6, 3, 9, 10, 7, 4, 2, 6, 4, 8, 5, 3];

const Wave: React.FC<{ bars: number; x: number; y: number; scale: number }> = ({ bars, x, y, scale }) => (
    <g transform={`translate(${x} ${y - (WAVE_HEIGHT * scale) / 2}) scale(${scale})`} fill="url(#signal-wave)">
        {SOUND.slice(0, bars).map((level, index) => (
            <g key={index} className="signal-bar" style={{ animationDelay: `${-((index * 7) % 11) * 170}ms` }}><WaveBar index={index} level={level / 10} /></g>
        ))}
    </g>
);

// A line, and the light on it. `order` is when the light gets there.
const Link: React.FC<{ d: string; order: number }> = ({ d, order }) => (
    <>
        <path d={d} className="signal-line" />
        <path d={d} pathLength={100} className="signal-light" style={{ animationDelay: `${order * 700}ms` }} />
    </>
);

const Node: React.FC<{ x: number; y: number; width: number; height: number; size: number; root?: boolean; children: string }> = ({ x, y, width, height, size, root, children }) => (
    <g>
        <rect x={x} y={y - height / 2} width={width} height={height} rx={root ? height / 2 : 9} className={root ? 'signal-root' : 'signal-node'} />
        <text x={x + width / 2} y={y} dy="0.35em" textAnchor="middle" fontSize={size} className={root ? 'signal-root-text' : 'signal-text'}>{children}</text>
    </g>
);

const Tasks: React.FC<{ mobile?: boolean }> = ({ mobile }) => (
    <>
        {['Kevin', 'Ryan'].map((name, index) => {
            const x = mobile ? 10 + 170 * index : 1000;
            const y = mobile ? 240 : 76 + 48 * index;
            return (
                <React.Fragment key={name}>
                    <Link d={mobile ? `M175 202Q175 214 ${x + 80} 224` : `M956 100C980 100 980 ${y} 1000 ${y}`} order={mobile ? 2 : 3} />
                    <g transform={`translate(${x} ${y})`}>
                        <rect y={-16} width={mobile ? 160 : 186} height={32} rx={9} className="signal-current" />
                        <path d="M14 -1l4 4 8 -8" fill="none" stroke="#1a72e6" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                        <text x={36} dy="0.35em" fontSize={14} className="signal-text">{name}</text>
                        <text x={mobile ? 100 : 122} dy="0.35em" fontSize={13} className="signal-time">{index ? '01:06' : '00:52'}</text>
                    </g>
                </React.Fragment>
            );
        })}
    </>
);

const SignalToMap: React.FC = () => {
    const { t } = useTranslation();
    const branches = [t('home.signalBranch1'), t('home.signalBranch2'), t('home.signalBranch3')];
    const lines = [['00:19', t('home.signalLine1')], ['00:31', t('home.signalLaunch')], ['00:38', t('home.signalCopy')]];
    const root = t('home.showNote1');
    const stages: [number, string][] = [[125, t('home.demoRecord')], [396, t('home.signalTranscript')], [647, t('home.demoNote')], [868, t('home.demoMap')], [1093, t('home.demoTasks')]];
    return (
        <div className="signal" aria-hidden>
            <svg width="0" height="0" className="absolute"><defs>
                <linearGradient id="signal-wave" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={SOUND.length * WAVE_STEP} y2="0">
                    <stop offset="0" stopColor="#1a72e6" stopOpacity="0.2" /><stop offset="0.55" stopColor="#1a72e6" /><stop offset="1" stopColor="#00a8e8" />
                </linearGradient>
            </defs></svg>
            <svg viewBox="0 0 1200 236" className="hidden md:block w-full h-auto">
                <Wave bars={40} x={15} y={100} scale={1.1} />
                <Link d="M235 100H260" order={0} />
                {lines.map(([time, words], index) => (
                    <g key={time} transform={`translate(260 ${52 + index * 48})`} className={index === 1 ? undefined : 'opacity-60'}>
                        <rect y={-18} width={272} height={36} rx={9} className={index === 1 ? 'signal-current' : 'signal-node'} />
                        <text x={14} dy="0.35em" fontSize={12} className="signal-time">{time}</text>
                        <text x={62} dy="0.35em" fontSize={14} className="signal-text">{words}</text>
                    </g>
                ))}
                <Link d="M532 100H572" order={1} />
                <Node x={572} y={100} width={150} height={42} size={15} root>{root}</Node>
                {branches.map((branch, index) => (
                    <React.Fragment key={branch}>
                        <Link d={index === 1 ? 'M722 100H780' : `M722 100C751 100 751 ${52 + index * 48} 780 ${52 + index * 48}`} order={2} />
                        <Node x={780} y={52 + index * 48} width={176} height={36} size={14}>{branch}</Node>
                    </React.Fragment>
                ))}
                <Tasks />
                {stages.map(([x, name]) => <text key={x} x={x} y={212} textAnchor="middle" fontSize={14} className="signal-stage">{name}</text>)}
            </svg>
            {/* Too narrow for a row: from the top down. */}
            <svg viewBox="0 0 350 264" className="md:hidden w-full max-w-[26rem] mx-auto h-auto">
                <Wave bars={40} x={25} y={36} scale={1.5} />
                <Link d="M175 66V92" order={0} />
                <Node x={105} y={110} width={140} height={36} size={14} root>{root}</Node>
                {branches.map((branch, index) => (
                    <React.Fragment key={branch}>
                        <Link d={index === 1 ? 'M175 128V170' : `M175 128C175 152 ${58 + index * 117} 146 ${58 + index * 117} 170`} order={1} />
                        <Node x={2 + index * 117} y={186} width={112} height={32} size={11}>{branch}</Node>
                    </React.Fragment>
                ))}
                <Tasks mobile />
            </svg>
        </div>
    );
};

export default SignalToMap;
