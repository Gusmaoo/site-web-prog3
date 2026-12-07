const express = require('express');
const { only, frequencias } = require('./comum');
const router = express.Router();

router.get('/', only('aluno'), (req, res) => res.json(frequencias(req.user.id)));

module.exports = router;
