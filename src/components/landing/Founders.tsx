import { useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Github, Linkedin, ExternalLink, Code2, Brain, BarChart3, GraduationCap, ArrowRight } from "lucide-react";
import { useIntersectionPrefetch } from "../../hooks/useIntersectionPrefetch";

interface LandingFounder {
  name: string;
  role: string;
  tagline: string;
  image: string;
  about: string;
  skills: string[];
  github?: string;
  linkedin?: string;
  portfolio?: string;
  icon: typeof Code2;
  projects: {
    title: string;
    desc: string;
  }[];
}

const founders: LandingFounder[] = [
  {
    name: "Paras",
    role: "Founder & CEO",
    tagline: "Applied AI & Data Science @ IIT Jodhpur",
    image: "https://github.com/parasbishnoi029.png",
    about: "Applied AI & Data Science specialist at IIT Jodhpur focusing on deep learning architectures, scalable ML data pipelines, and decision intelligence. Paras leads executive product strategy, investor relations, and core AI model alignment.",
    skills: ["Executive Strategy", "Applied AI", "PyTorch", "Full-Stack", "MLOps"],
    github: "https://github.com/parasbishnoi029",
    linkedin: "https://www.linkedin.com/in/paras029",
    portfolio: "https://parasfolio.qd.je/",
    icon: Code2,
    projects: [
      {
        title: "CodeBridge Extension",
        desc: "Developer productivity extension facilitating context-aware code translation and syntax prediction."
      },
      {
        title: "Neural Network Scratch",
        desc: "Pure Python & NumPy implementation of multi-layer neural network with gradient checks."
      }
    ]
  },
  {
    name: "Karunya Sharma",
    role: "Co-Founder & CTO",
    tagline: "Applied AI & Data Science @ IIT Jodhpur",
    image: "https://github.com/karunyasharma.png",
    about: "Co-Founder & CTO at Vivexa. Passionate about AI research, predictive models, and real-time database integrations. Karunya architected Vivexa's high-performance query execution kernel and LLM pipeline.",
    skills: ["CTO Leadership", "Machine Learning", "Generative AI", "Rust Kernel", "Systems"],
    github: "https://github.com/karunyasharma",
    linkedin: "https://www.linkedin.com/in/karunyasharma",
    portfolio: "https://karunyasharma.github.io/Karunyafolio/",
    icon: Brain,
    projects: [
      {
        title: "Agent Architecture",
        desc: "Intelligent agent framework coordinating multiple sub-agents to parse complex schema statistics."
      },
      {
        title: "Forecasting Engine",
        desc: "Automated time-series model utilizing Prophet to forecast enterprise metrics with high confidence."
      }
    ]
  },
  {
    name: "Sarthak Singh",
    role: "Co-Founder & Business Analyst",
    tagline: "BS in Applied AI and Data Science, IIT Jodhpur (2025–2029)",
    image: "/assets/aistudio/WhatsApp_Image_2026-12-12_at_8.21.46_PM_d0abcb69.jpeg",
    about: "Applied AI & Data Science undergraduate at IIT Jodhpur focused on data-driven business intelligence, analytical problem-solving, and AI-powered innovation. Sarthak bridges business strategy and technology through data analytics, AI research, market intelligence, and intelligent automation. At Vivexa, he contributes to business analysis, strategic development, and translating complex business requirements into scalable technology-driven solutions.",
    skills: [
      "Python",
      "SQL",
      "MySQL",
      "Data Analytics",
      "Data Visualization",
      "Artificial Intelligence",
      "AI Research",
      "Business Analysis",
      "Market Research",
      "Strategic Planning",
      "AI Automation"
    ],
    icon: BarChart3,
    projects: [
      {
        title: "CodeSense-AI — Intelligent Code Analysis",
        desc: "An AI-powered code analysis project focused on detecting programming errors, analysing code structures, and generating contextual explanations to improve debugging and developer productivity."
      }
    ]
  }
];

export function Founders() {
  const [hoveredFounder, setHoveredFounder] = useState<string | null>(null);
  const [activeProjectTab, setActiveProjectTab] = useState<Record<string, number>>({
    "Paras": 0,
    "Karunya Sharma": 0,
    "Sarthak Singh": 0
  });

  const imageUrls = founders.map(f => f.image);
  const { elementRef } = useIntersectionPrefetch<HTMLDivElement>({
    urls: imageUrls,
    observerOptions: { rootMargin: "150px" }
  });

  return (
    <section 
      ref={elementRef}
      className="relative z-10 py-24 sm:py-32 overflow-hidden bg-[#09090b]/80" 
      id="founders"
    >
      {/* Background decorations */}
      <div className="absolute top-1/2 left-0 -translate-y-1/2 w-[500px] h-[500px] bg-zinc-900 rounded-full blur-[120px] pointer-events-none" />
      <div className="absolute top-1/2 right-0 -translate-y-1/2 w-[500px] h-[500px] bg-zinc-900 rounded-full blur-[120px] pointer-events-none" />

      <div className="relative z-10 mx-auto max-w-7xl px-6 lg:px-8">
        
        <div className="mx-auto max-w-2xl text-center mb-16 lg:mb-24">
          <motion.div
            initial={{ opacity: 0, y: 15 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5 }}
            className="space-y-2"
          >
            <h2 className="text-xs font-semibold leading-7 text-zinc-200 uppercase tracking-widest">
              The Visionaries
            </h2>
            <p className="text-4xl font-black tracking-tight text-zinc-50 sm:text-5xl">
              Meet the Founders
            </p>
            <p className="text-sm text-zinc-400 leading-relaxed max-w-lg mx-auto">
              Built by Applied AI and Systems engineers from IIT Jodhpur obsessed with eliminating raw data constraints.
            </p>
          </motion.div>
        </div>

        <div className="grid grid-cols-1 gap-8 md:grid-cols-2 lg:grid-cols-3">
          {founders.map((founder, index) => {
            const FounderIcon = founder.icon;
            const activeProjIdx = activeProjectTab[founder.name] || 0;
            const currentProject = founder.projects[activeProjIdx];

            return (
              <motion.div
                key={founder.name}
                initial={{ opacity: 0, y: 30 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.6, delay: index * 0.15 }}
                onMouseEnter={() => setHoveredFounder(founder.name)}
                onMouseLeave={() => setHoveredFounder(null)}
                className={`group relative rounded-3xl border p-7 sm:p-8 transition-all duration-300 backdrop-blur-xl flex flex-col h-full ${
                  hoveredFounder === founder.name
                    ? "border-zinc-700 bg-[#111114] shadow-2xl"
                    : "border-zinc-800/60 bg-[#111114]"
                }`}
              >
                <div className="relative z-10 flex flex-col sm:flex-row lg:flex-col xl:flex-row gap-5 items-center sm:items-start lg:items-center xl:items-start">
                  
                  {/* Founder photo */}
                  <div className="relative shrink-0 group/img mx-auto sm:mx-0">
                    <div className="absolute -inset-0.5 rounded-2xl bg-zinc-100 text-zinc-950 blur opacity-20 group-hover/img:opacity-100 transition-opacity" />
                    <div className="h-28 w-28 rounded-2xl overflow-hidden border border-zinc-800 bg-[#09090b]">
                      <img loading="lazy"
                        src={founder.image}
                        alt={founder.name}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                        onError={(e) => {
                          (e.target as HTMLImageElement).src = `https://ui-avatars.com/api/?name=${encodeURIComponent(founder.name)}&background=0D1117&color=818CF8&size=256&font-size=0.33&bold=true`;
                        }}
                      />
                    </div>
                    <div className="absolute -bottom-2 -right-2 h-9 w-9 rounded-xl bg-[#111114] border border-zinc-800 flex items-center justify-center text-zinc-200 shadow-lg group-hover:scale-110 transition-transform">
                      <FounderIcon className="h-4 w-4" />
                    </div>
                  </div>

                  <div className="flex-1 space-y-2 text-center sm:text-left lg:text-center xl:text-left">
                    <h3 className="text-2xl font-black text-zinc-100 group-hover:text-zinc-200 transition-colors">
                      {founder.name}
                    </h3>
                    <div className="flex flex-col sm:flex-row sm:items-center gap-x-2 gap-y-1 text-xs">
                      <span className="font-bold text-zinc-200 uppercase tracking-wider">{founder.role}</span>
                      <span className="text-slate-700 hidden sm:inline">•</span>
                      <span className="text-zinc-400">{founder.tagline}</span>
                    </div>
                    
                    <p className="text-xs text-zinc-300 leading-relaxed pt-1">
                      {founder.about}
                    </p>
                  </div>
                </div>

                {/* Interactive Projects tab from their portfolio */}
                <div className="relative z-10 bg-[#09090b]/60 rounded-2xl border border-zinc-900 p-4 mt-6 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[9px] font-bold text-zinc-500 uppercase tracking-widest font-mono">Portfolio Highlights</span>
                    <div className="flex gap-1">
                      {founder.projects.map((_, pIdx) => (
                        <button
                          key={pIdx}
                          onClick={() => setActiveProjectTab(prev => ({ ...prev, [founder.name]: pIdx }))}
                          className={`h-1 w-3 rounded-full transition-all ${
                            activeProjIdx === pIdx ? "bg-zinc-100 text-zinc-950" : "bg-zinc-800 hover:bg-zinc-700"
                          }`}
                        />
                      ))}
                    </div>
                  </div>

                  <AnimatePresence mode="wait">
                    <motion.div
                      key={activeProjIdx}
                      initial={{ opacity: 0, x: 5 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -5 }}
                      transition={{ duration: 0.15 }}
                      className="space-y-1"
                    >
                      <div className="text-[11px] font-bold text-zinc-200 flex items-center gap-1">
                        <span>{currentProject.title}</span>
                        <ArrowRight className="h-3 w-3 opacity-60" />
                      </div>
                      <p className="text-[10px] text-zinc-400 leading-relaxed">
                        {currentProject.desc}
                      </p>
                    </motion.div>
                  </AnimatePresence>
                </div>

                <div className="relative z-10 mt-6 pt-6 border-t border-zinc-800/60 flex-1 flex flex-col justify-end">
                  <div className="flex flex-wrap gap-1.5 mb-6">
                    {founder.skills.map((skill) => (
                      <span
                        key={skill}
                        className="inline-flex items-center rounded-lg bg-zinc-800/20 px-2.5 py-1 text-[10px] font-medium text-zinc-400 border border-zinc-800/40"
                      >
                        {skill}
                      </span>
                    ))}
                  </div>

                  <div className="flex items-center gap-4">
                    {founder.portfolio ? (
                      <a
                        href={founder.portfolio}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-zinc-900 hover:bg-zinc-800/80 border border-zinc-700 px-4 py-2 text-xs font-bold text-zinc-50 transition-all"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Full Portfolio
                      </a>
                    ) : (
                      <span className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-[#09090b] border border-zinc-800 px-4 py-2 text-xs font-bold text-zinc-300">
                        <GraduationCap className="h-3.5 w-3.5 text-zinc-400" />
                        IIT Jodhpur • 2025–2029
                      </span>
                    )}
                    {(founder.github || founder.linkedin) && (
                      <div className="flex items-center gap-2">
                        {founder.github && (
                          <a
                            href={founder.github}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#09090b] border border-zinc-800 text-zinc-400 transition-all hover:text-zinc-50"
                          >
                            <Github className="h-4 w-4" />
                          </a>
                        )}
                        {founder.linkedin && (
                          <a
                            href={founder.linkedin}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#09090b] border border-zinc-800 text-zinc-400 transition-all hover:text-zinc-50"
                          >
                            <Linkedin className="h-4 w-4" />
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
