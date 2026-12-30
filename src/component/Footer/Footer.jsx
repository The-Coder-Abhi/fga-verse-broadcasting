import React, { useState, useEffect } from 'react';
import './Footer.css';
import logo from '../../img/logo.svg';

const Footer = () => {
  const [now, setNow] = useState(() => new Date());

  // Keep the clock updating live every 15 seconds on the TV
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(timer);
  }, []);

  const formattedDate = now.toLocaleDateString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  return (
    <div className="footer-wrapper">
      <a
        href="https://www.youtube.com/@fgamumbai1984/live"
        target="_blank"
        rel="noreferrer"
      >
        <img src={logo} alt="FGA logo" />
      </a>
      <h4 className="footer-date">{formattedDate}</h4>
    </div>
  );
};

export default Footer;