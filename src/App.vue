<script setup>
import { ref } from 'vue';
const tabs = ['داشبورد','ورود اطلاعات','اسناد ورود انبار','فاکتورهای فروش','اطلاعات تطابق','شرح خطاها','XML و دانلودها'];
const active = ref('داشبورد');
</script>
<template>
  <main dir="rtl" lang="fa"><h1>IMED Manager</h1><nav><button v-for="tab in tabs" :key="tab" @click="active=tab">{{ tab }}</button></nav><h2>{{active}}</h2><p>این ساختار برای مهاجرت تدریجی آماده شده است. نسخه عملیاتی فعلاً در index.html اصلی حفظ شده است.</p></main>
</template>
